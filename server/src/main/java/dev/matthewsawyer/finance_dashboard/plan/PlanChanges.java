package dev.matthewsawyer.finance_dashboard.plan;

import dev.matthewsawyer.finance_dashboard.model.PlanBillSeen;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlan;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanBucket;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanItem;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanLine;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringCandidate;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayment;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayments;
import dev.matthewsawyer.finance_dashboard.repository.PlanBillSeenRepository;
import dev.matthewsawyer.finance_dashboard.repository.SpendingPlanRepository;
import dev.matthewsawyer.finance_dashboard.sorting.PlanLines;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Keeps a saved plan up with the recurring payments it was filled in from. The saved amounts
 * always win: a bill that appears, changes price or ends is suggested, and the plan changes only
 * when the user accepts. One they turn down stays quiet until its amount changes again.
 */
@Service
public class PlanChanges {

    /** What take-home pay goes by, in place of a payment's stream id. */
    public static final String TAKE_HOME = "take-home";

    /** The rest of a line's own amount, once a bill that was part of it is listed on its own. */
    static final String REST_OF_LINE = "Other";

    private static final BigDecimal SMALLEST_CHANGE = BigDecimal.ONE;

    private final SpendingPlanRepository planRepository;
    private final PlanBillSeenRepository seenRepository;
    private final RecurringPayments recurringPayments;

    public PlanChanges(
            SpendingPlanRepository planRepository,
            PlanBillSeenRepository seenRepository,
            RecurringPayments recurringPayments
    ) {
        this.planRepository = planRepository;
        this.seenRepository = seenRepository;
        this.recurringPayments = recurringPayments;
    }

    public enum Type {
        /** A bill that isn't on the plan. */
        ADD,
        /** A bill on the plan at another amount. */
        AMOUNT,
        /** A bill on the plan that stopped, or that the user said doesn't repeat. */
        REMOVE,
        /** Take-home pay that's different from the plan's. */
        PAY
    }

    /**
     * A suggested change to the plan.
     *
     * @param id the payment's stream id, or {@link #TAKE_HOME}
     * @param bucket where the bill is or would go, with {@code line}; null when the user has to say
     * @param amount what it comes to in a month now; null when it ended
     * @param planAmount what the plan has; null when it has nothing
     * @param lineAmount for a bill to add, the line's own amount it would be part of, if it has one
     * @param ended why a bill would come off; null otherwise
     */
    public record Change(
            String id,
            Type type,
            String name,
            SpendingPlanBucket bucket,
            String line,
            BigDecimal amount,
            BigDecimal planAmount,
            BigDecimal lineAmount,
            RecurringPayments.Ended ended,
            String category,
            String categoryDetailed
    ) {
    }

    /** The line a recurring payment is on. */
    public record OnPlan(String streamId, SpendingPlanBucket bucket, String line) {
    }

    public record LineName(SpendingPlanBucket bucket, String name) {
    }

    /** What's on the plan, what could change, and the lines a bill could go on. */
    public record Changes(List<OnPlan> onPlan, List<Change> changes, List<LineName> lines) {
    }

    /**
     * The user's answer to a change.
     *
     * @param amount the amount they were shown, or null to take it as it is
     * @param bucket with {@code line}, where to put a bill instead of where it was suggested
     */
    public record Answer(
            String id, Type type, boolean accepted, BigDecimal amount, SpendingPlanBucket bucket, String line) {
    }

    /** The change isn't there any more, or isn't what the user was shown. */
    public static class OutdatedChangeException extends RuntimeException {
        OutdatedChangeException(String id) {
            super("No such change to " + id);
        }
    }

    /** Empty when the user has no plan. */
    @Transactional(readOnly = true)
    public Optional<Changes> find(UUID userId) {
        return planRepository.findByUserId(userId).map(plan -> new State(userId, plan).changes());
    }

    /**
     * Applies the answers together, or none of them. Accepting a bill that's on no line and comes
     * without one leaves it suggested, for the user to choose its line.
     *
     * @throws OutdatedChangeException when a change isn't what the user was shown
     */
    @Transactional
    public Optional<Changes> answer(UUID userId, List<Answer> answers) {
        return planRepository.findByUserId(userId).map(plan -> {
            State state = new State(userId, plan);
            for (Answer answer : answers) {
                state.answer(answer);
            }
            plan.touch();
            planRepository.saveAndFlush(plan);
            seenRepository.flush();
            return new State(userId, plan).changes();
        });
    }

    /** Forgets the answer to a change, and with {@code added} takes the bill off the plan again. */
    @Transactional
    public Optional<Changes> undo(UUID userId, String id, boolean added) {
        return planRepository.findByUserId(userId).map(plan -> {
            State state = new State(userId, plan);
            if (added) {
                state.takeOff(id);
                plan.touch();
                planRepository.saveAndFlush(plan);
            }
            state.forget(id);
            seenRepository.flush();
            return new State(userId, plan).changes();
        });
    }

    /** What the plan had before a save, for {@link #planSaved}. */
    public record Before(boolean existed, BigDecimal takeHome, Map<String, BigDecimal> bills) {

        public static final Before NOTHING = new Before(false, null, Map.of());

        public static Before of(SpendingPlan plan) {
            return new Before(true, plan.getTakeHome(), billsOf(plan));
        }
    }

    /**
     * Settles what the user decided by saving the plan, so it isn't suggested back to them: the
     * bills they put on, took off, changed or were offered and left out. A change they haven't
     * touched is still suggested.
     *
     * @param offered the stream ids of the bills the editor offered
     */
    @Transactional
    public void planSaved(UUID userId, Before before, Collection<String> offered) {
        SpendingPlan plan = planRepository.findByUserId(userId).orElseThrow();
        State state = new State(userId, plan);
        Map<String, BigDecimal> now = billsOf(plan);
        for (RecurringPayment payment : state.counting) {
            String id = payment.streamId();
            boolean was = before.bills().containsKey(id);
            boolean is = now.containsKey(id);
            boolean changed = was && is && !same(before.bills().get(id), now.get(id));
            if (was != is || changed || (!is && offered.contains(id))) {
                state.settle(id, PlanSuggestions.monthlyAmount(payment));
            }
        }
        if (!before.existed() || !same(before.takeHome(), plan.getTakeHome())) {
            BigDecimal pay = PlanSuggestions.takeHome(state.counting);
            if (pay != null) {
                state.settle(TAKE_HOME, pay);
            }
        }
    }

    private static Map<String, BigDecimal> billsOf(SpendingPlan plan) {
        Map<String, BigDecimal> bills = new HashMap<>();
        for (SpendingPlanLine line : plan.getLines()) {
            for (SpendingPlanItem item : line.getItems()) {
                if (item.getStreamId() != null) {
                    bills.put(item.getStreamId(), item.getAmount());
                }
            }
        }
        return bills;
    }

    private static boolean same(BigDecimal a, BigDecimal b) {
        return a == null || b == null ? a == b : a.compareTo(b) == 0;
    }

    /** Whether an amount moved enough to mention: by a dollar and by 1%. */
    static boolean moved(BigDecimal from, BigDecimal to) {
        if (from == null || to == null) {
            return from != to;
        }
        BigDecimal difference = from.subtract(to).abs();
        return difference.compareTo(SMALLEST_CHANGE) >= 0
                && difference.multiply(BigDecimal.valueOf(100)).compareTo(from.abs()) >= 0;
    }

    /** Where a payment is on the plan; no item when it's a line of its own by the same name. */
    private record Place(SpendingPlanLine line, SpendingPlanItem item) {
    }

    /** A user's plan against the payments that count right now. */
    private class State {

        private final UUID userId;
        private final SpendingPlan plan;
        private final List<RecurringPayment> counting;
        private final Set<String> steady;
        private final Map<String, PlanBillSeen> seen = new HashMap<>();

        State(UUID userId, SpendingPlan plan) {
            this.userId = userId;
            this.plan = plan;
            this.counting = recurringPayments.counted(userId).payments();
            this.steady = recurringPayments.steady(userId, counting);
            seenRepository.findAllByUserId(userId).forEach(each -> seen.put(each.getStreamId(), each));
        }

        Changes changes() {
            Map<String, Place> places = places();
            List<Change> changes = new ArrayList<>();
            pay().ifPresent(changes::add);
            List<OnPlan> onPlan = new ArrayList<>();
            for (RecurringPayment payment : counting) {
                Place place = places.get(payment.streamId());
                if (place != null) {
                    onPlan.add(new OnPlan(payment.streamId(), place.line().getBucket(), place.line().getName()));
                    amount(payment, place).ifPresent(changes::add);
                } else if (PlanSuggestions.isBill(payment) && isNews(payment, payment.streamId())) {
                    changes.add(add(payment));
                }
            }
            changes.addAll(ended(places));
            return new Changes(onPlan, changes, plan.getLines().stream()
                    .filter(line -> !line.getName().isBlank())
                    .map(line -> new LineName(line.getBucket(), line.getName()))
                    .toList());
        }

        /**
         * Where each payment is on the plan: by its stream id, by the id it had before Plaid
         * detected it, or by name. A bank connected again sends its bills under new ids, and the
         * user may have typed a bill in themselves.
         */
        private Map<String, Place> places() {
            Map<String, Place> places = new HashMap<>();
            Set<SpendingPlanItem> taken = new HashSet<>();
            for (RecurringPayment payment : counting) {
                find(payment, taken, false).ifPresent(place -> {
                    places.put(payment.streamId(), place);
                    taken.add(place.item());
                });
            }
            for (RecurringPayment payment : counting) {
                if (!payment.inflow() && !places.containsKey(payment.streamId())) {
                    find(payment, taken, true).ifPresent(place -> {
                        places.put(payment.streamId(), place);
                        if (place.item() != null) {
                            taken.add(place.item());
                        }
                    });
                }
            }
            return places;
        }

        private Optional<Place> find(RecurringPayment payment, Set<SpendingPlanItem> taken, boolean byName) {
            String name = PlanSuggestions.item(payment).name();
            for (SpendingPlanLine line : plan.getLines()) {
                for (SpendingPlanItem item : line.getItems()) {
                    if (!taken.contains(item) && (byName
                            ? item.getName().equalsIgnoreCase(name)
                            : isIdOf(item.getStreamId(), payment))) {
                        return Optional.of(new Place(line, item));
                    }
                }
                if (byName && line.getItems().isEmpty() && line.getAmount() != null
                        && line.getName().equalsIgnoreCase(name)) {
                    return Optional.of(new Place(line, null));
                }
            }
            return Optional.empty();
        }

        private static boolean isIdOf(String streamId, RecurringPayment payment) {
            return streamId != null && (streamId.equals(payment.streamId())
                    || payment.kind() != null && payment.merchantKey() != null
                    && streamId.equals(RecurringCandidate.streamId(payment.kind(), payment.merchantKey())));
        }

        /** Whether a payment's amount hasn't been settled yet, or has moved since it was. */
        private boolean isNews(RecurringPayment payment, String id) {
            PlanBillSeen settled = seen.get(id);
            return settled == null || settled.getMonthlyAmount() == null
                    || steady.contains(payment.streamId())
                    && moved(settled.getMonthlyAmount(), PlanSuggestions.monthlyAmount(payment));
        }

        private Optional<Change> amount(RecurringPayment payment, Place place) {
            BigDecimal now = PlanSuggestions.monthlyAmount(payment);
            if (place.item() == null || !steady.contains(payment.streamId())
                    || !moved(place.item().getAmount(), now) || !isNews(payment, payment.streamId())) {
                return Optional.empty();
            }
            return Optional.of(new Change(payment.streamId(), Type.AMOUNT, PlanSuggestions.item(payment).name(),
                    place.line().getBucket(), place.line().getName(), now, place.item().getAmount(), null, null,
                    payment.category(), payment.categoryDetailed()));
        }

        private Change add(RecurringPayment payment) {
            boolean placed = PlanSuggestions.isOnALine(payment);
            BigDecimal lineAmount = placed ? line(payment.planBucket(), payment.planLine())
                    .filter(line -> line.getItems().isEmpty())
                    .map(SpendingPlanLine::getAmount)
                    .filter(amount -> amount.signum() > 0)
                    .orElse(null) : null;
            return new Change(payment.streamId(), Type.ADD, PlanSuggestions.item(payment).name(),
                    placed ? payment.planBucket() : null, placed ? payment.planLine() : null,
                    PlanSuggestions.monthlyAmount(payment), null, lineAmount, null,
                    payment.category(), payment.categoryDetailed());
        }

        private List<Change> ended(Map<String, Place> places) {
            Set<SpendingPlanItem> live = new HashSet<>();
            places.values().forEach(place -> live.add(place.item()));
            List<Change> changes = new ArrayList<>();
            Map<String, RecurringPayments.Ended> ended = null;
            for (SpendingPlanLine line : plan.getLines()) {
                for (SpendingPlanItem item : line.getItems()) {
                    String id = item.getStreamId();
                    if (id == null || live.contains(item)
                            || seen.containsKey(id) && seen.get(id).getMonthlyAmount() == null) {
                        continue;
                    }
                    // Only worked out when something on the plan has gone.
                    if (ended == null) {
                        ended = recurringPayments.ended(userId, counting);
                    }
                    if (ended.containsKey(id)) {
                        changes.add(new Change(id, Type.REMOVE, item.getName(), line.getBucket(), line.getName(),
                                null, item.getAmount(), null, ended.get(id), null, null));
                    }
                }
            }
            return changes;
        }

        /** Pay that's different each time would be wrong again next month, so it isn't suggested. */
        private Optional<Change> pay() {
            List<RecurringPayment> paychecks = counting.stream().filter(PlanSuggestions::isPay).toList();
            BigDecimal now = PlanSuggestions.takeHome(counting);
            BigDecimal planned = plan.getTakeHome();
            PlanBillSeen settled = seen.get(TAKE_HOME);
            boolean allSteady = paychecks.stream().allMatch(payment -> steady.contains(payment.streamId()));
            if (now == null || planned != null && !allSteady || !moved(planned, now)
                    || settled != null && !(allSteady && moved(settled.getMonthlyAmount(), now))) {
                return Optional.empty();
            }
            return Optional.of(new Change(TAKE_HOME, Type.PAY, null, null, null, now, planned, null, null,
                    null, null));
        }

        void answer(Answer answer) {
            Change change = changes().changes().stream()
                    .filter(each -> each.id().equals(answer.id()) && each.type() == answer.type())
                    .findFirst()
                    // A bill they turned down earlier isn't suggested, but can still be added.
                    .or(() -> answer.type() == Type.ADD && answer.accepted() ? offPlan(answer.id()) : Optional.empty())
                    .orElseThrow(() -> new OutdatedChangeException(answer.id()));
            if (answer.amount() != null && (change.amount() == null || !same(answer.amount(), change.amount()))) {
                throw new OutdatedChangeException(answer.id());
            }
            if (answer.accepted() && !accept(change, answer)) {
                forget(change.id());
                return;
            }
            settle(change.id(), change.amount());
        }

        private Optional<Change> offPlan(String id) {
            Map<String, Place> places = places();
            return counting.stream()
                    .filter(payment -> payment.streamId().equals(id) && PlanSuggestions.isBill(payment)
                            && !places.containsKey(id))
                    .findFirst()
                    .map(this::add);
        }

        /** Returns false when the bill has no line to go on. */
        private boolean accept(Change change, Answer answer) {
            switch (change.type()) {
                case PAY -> plan.setTakeHome(change.amount());
                case AMOUNT -> places().get(change.id()).item().follow(change.amount(), change.id());
                case REMOVE -> {
                    for (SpendingPlanLine line : plan.getLines()) {
                        item(line, change.id()).ifPresent(item -> {
                            line.remove(item);
                            // Otherwise what the line counted at before the bill would come back.
                            if (line.getItems().isEmpty()) {
                                line.clearAmount();
                            }
                        });
                    }
                }
                case ADD -> {
                    boolean chosen = answer.bucket() != null && answer.line() != null;
                    SpendingPlanBucket bucket = chosen ? answer.bucket() : change.bucket();
                    String name = chosen ? answer.line() : change.line();
                    if (bucket == null || name == null) {
                        return false;
                    }
                    add(line(bucket, name).orElseGet(() -> plan.add(
                            new SpendingPlanLine(bucket, name, null, false, null, List.of()))), change);
                }
            }
            return true;
        }

        /**
         * A line's own amount is what the user spends on it, which the bill is part of, so the bill
         * comes out of it rather than on top: $60 for Phone stays $60 with a $55 bill on it.
         */
        private void add(SpendingPlanLine line, Change change) {
            BigDecimal rest = line.getItems().isEmpty() && line.getAmount() != null
                    ? line.getAmount().subtract(change.amount()).setScale(2, RoundingMode.HALF_UP)
                    : BigDecimal.ZERO;
            line.add(new SpendingPlanItem(change.name(), change.amount(), change.id()));
            if (rest.signum() > 0) {
                line.add(new SpendingPlanItem(REST_OF_LINE, rest, null));
            }
        }

        /** Takes off a bill that was just added, leaving the plan as it was before. */
        void takeOff(String id) {
            for (SpendingPlanLine line : List.copyOf(plan.getLines())) {
                item(line, id).ifPresent(item -> {
                    line.remove(item);
                    List<SpendingPlanItem> left = line.getItems();
                    if (line.getAmount() != null && left.size() == 1 && left.get(0).getStreamId() == null
                            && REST_OF_LINE.equals(left.get(0).getName())) {
                        line.remove(left.get(0));
                    }
                    if (left.isEmpty() && line.getAmount() == null && !isDefault(line)) {
                        plan.remove(line);
                    }
                });
            }
        }

        private boolean isDefault(SpendingPlanLine line) {
            List<String> defaults = switch (line.getBucket()) {
                case FIXED_COSTS -> PlanLines.DEFAULT.fixedCosts();
                case INVESTMENTS -> PlanLines.DEFAULT.investments();
                case SAVINGS -> PlanLines.DEFAULT.savings();
            };
            return defaults.contains(line.getName());
        }

        private Optional<SpendingPlanLine> line(SpendingPlanBucket bucket, String name) {
            return plan.getLines().stream()
                    .filter(line -> line.getBucket() == bucket && line.getName().equals(name))
                    .findFirst();
        }

        private Optional<SpendingPlanItem> item(SpendingPlanLine line, String id) {
            return line.getItems().stream().filter(item -> id.equals(item.getStreamId())).findFirst();
        }

        void settle(String id, BigDecimal monthlyAmount) {
            PlanBillSeen row = seen.computeIfAbsent(id, key -> new PlanBillSeen(userId, key));
            row.setMonthlyAmount(monthlyAmount);
            seenRepository.save(row);
        }

        void forget(String id) {
            PlanBillSeen row = seen.remove(id);
            if (row != null) {
                seenRepository.delete(row);
            }
        }
    }
}
