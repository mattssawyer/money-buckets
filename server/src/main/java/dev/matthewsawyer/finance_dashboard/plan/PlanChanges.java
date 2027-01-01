package dev.matthewsawyer.finance_dashboard.plan;

import dev.matthewsawyer.finance_dashboard.model.PlanBillSeen;
import dev.matthewsawyer.finance_dashboard.model.PlanCheckIn;
import dev.matthewsawyer.finance_dashboard.model.RecurringFrequency;
import dev.matthewsawyer.finance_dashboard.model.RecurringMerchant;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlan;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanBucket;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanItem;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanLine;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringCandidate;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayment;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayments;
import dev.matthewsawyer.finance_dashboard.repository.PlanBillSeenRepository;
import dev.matthewsawyer.finance_dashboard.repository.PlanCheckInRepository;
import dev.matthewsawyer.finance_dashboard.repository.SpendingPlanRepository;
import dev.matthewsawyer.finance_dashboard.sorting.PlanLines;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Keeps a saved plan up with the recurring payments it was filled in from. The saved amounts
 * always win: a bill that appears, changes price or ends is suggested, and the plan changes only
 * when the user accepts. One they turn down stays quiet until its amount changes again.
 *
 * <p>It would rather miss a change than bring up one that isn't real: small moves don't count,
 * and an amount that recent charges don't back up isn't suggested.
 */
@Service
public class PlanChanges {

    /** What take-home pay goes by, in place of a payment's stream id. */
    public static final String TAKE_HOME = "take-home";

    /** The rest of a line's own amount, once a bill that was part of it is listed on its own. */
    static final String REST_OF_LINE = "Other";

    private static final BigDecimal SMALLEST_CHANGE = BigDecimal.ONE;
    private static final BigDecimal SMALLEST_PERCENT = BigDecimal.TEN;
    /** Pay at or under this percent of the plan's can't wait for the next check-in. */
    private static final BigDecimal PAY_DROPPED_TO = BigDecimal.valueOf(75);
    /** An amount that has been the same for longer than this isn't worth dating. */
    private static final int MONTHS_TO_DATE = 6;
    private static final Set<String> LESS_THAN_MONTHLY = Set.of(
            RecurringFrequency.QUARTERLY.name(), RecurringFrequency.SEMI_ANNUALLY.name(),
            RecurringFrequency.ANNUALLY.name());

    private final SpendingPlanRepository planRepository;
    private final PlanBillSeenRepository seenRepository;
    private final PlanCheckInRepository checkInRepository;
    private final RecurringPayments recurringPayments;

    public PlanChanges(
            SpendingPlanRepository planRepository,
            PlanBillSeenRepository seenRepository,
            PlanCheckInRepository checkInRepository,
            RecurringPayments recurringPayments
    ) {
        this.planRepository = planRepository;
        this.seenRepository = seenRepository;
        this.checkInRepository = checkInRepository;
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
        PAY,
        /** Take-home pay that stopped coming. It can only be turned down: nothing replaces it. */
        PAY_STOPPED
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
     * @param since when the amount was first charged, or when pay last came; null when it isn't known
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
            String categoryDetailed,
            LocalDate since
    ) {
        private Change since(LocalDate since) {
            return new Change(id, type, name, bucket, line, amount, planAmount, lineAmount, ended, category,
                    categoryDetailed, since);
        }
    }

    /** What the user last settled for a bill; {@code existed} is false when they hadn't. */
    record Seen(String id, boolean existed, BigDecimal monthlyAmount) {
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
     * What to ask about in a month's check-in. A new amount has to have been charged in both of
     * the two months before, so one odd month isn't mentioned. When the check-in isn't due, only
     * pay that dropped a lot or stopped is here.
     */
    Changes forCheckIn(SpendingPlan plan, LocalDate month, boolean due) {
        return new State(plan.getUserId(), plan).forCheckIn(month, due);
    }

    /** The plan as it would be with these answers. Nothing is saved. */
    SpendingPlan preview(SpendingPlan plan, List<Answer> answers) {
        SpendingPlan copy = PlanSnapshot.of(plan).copy(plan);
        State state = new State(plan.getUserId(), copy, false);
        answers.forEach(state::answer);
        return copy;
    }

    List<Seen> seen(UUID userId, List<String> ids) {
        Map<String, PlanBillSeen> seen = new HashMap<>();
        seenRepository.findAllByUserId(userId).forEach(each -> seen.put(each.getStreamId(), each));
        return ids.stream().distinct()
                .map(id -> new Seen(id, seen.containsKey(id),
                        seen.containsKey(id) ? seen.get(id).getMonthlyAmount() : null))
                .toList();
    }

    void restore(UUID userId, List<Seen> before) {
        State state = new State(userId, planRepository.findByUserId(userId).orElseThrow());
        for (Seen each : before) {
            if (each.existed()) {
                state.settle(each.id(), each.monthlyAmount());
            } else {
                state.forget(each.id());
            }
        }
        seenRepository.flush();
    }

    /** The plan is changing some other way, which undoing the last check-in would lose. */
    private void keepCheckIn(UUID userId) {
        checkInRepository.findById(userId).ifPresent(PlanCheckIn::keep);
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
            keepCheckIn(userId);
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
            keepCheckIn(userId);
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
        keepCheckIn(userId);
        SpendingPlan plan = planRepository.findByUserId(userId).orElseThrow();
        State state = new State(userId, plan);
        Map<String, BigDecimal> now = billsOf(plan);
        for (RecurringPayment payment : state.counting) {
            String id = payment.streamId();
            boolean was = before.bills().containsKey(id);
            boolean is = now.containsKey(id);
            boolean changed = was && is && !same(before.bills().get(id), now.get(id));
            if (was != is || changed || (!is && offered.contains(id))) {
                state.settle(id, state.monthlyAmount(payment));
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

    private static boolean isNewAmount(Change change) {
        return change.type() == Type.AMOUNT || change.type() == Type.PAY && change.planAmount() != null;
    }

    /** Pay far under the plan's, which the rest of the plan depends on. */
    private static boolean isUrgent(Change change) {
        return change.type() == Type.PAY && change.amount().multiply(BigDecimal.valueOf(100))
                .compareTo(change.planAmount().multiply(PAY_DROPPED_TO)) <= 0;
    }

    /** Whether an amount moved enough to mention: by a dollar and by 10%. */
    static boolean moved(BigDecimal from, BigDecimal to) {
        if (from == null || to == null) {
            return from != to;
        }
        BigDecimal difference = from.subtract(to).abs();
        return difference.compareTo(SMALLEST_CHANGE) >= 0
                && difference.multiply(BigDecimal.valueOf(100)).compareTo(from.abs().multiply(SMALLEST_PERCENT)) >= 0;
    }

    /** Where a payment is on the plan; no item when it's part of a line's own amount. */
    private record Place(SpendingPlanLine line, SpendingPlanItem item) {
    }

    /** A user's plan against the payments that count right now. */
    private class State {

        private final UUID userId;
        private final SpendingPlan plan;
        private final List<RecurringPayment> counting;
        private final Set<String> steady;
        private final Map<RecurringMerchant, RecurringFrequency> paidLately;
        private final Map<String, PlanBillSeen> seen = new HashMap<>();
        private final Optional<LocalDate> payStopped;
        /** False to try answers out. */
        private final boolean saves;

        State(UUID userId, SpendingPlan plan) {
            this(userId, plan, true);
        }

        State(UUID userId, SpendingPlan plan, boolean saves) {
            this.saves = saves;
            this.userId = userId;
            this.plan = plan;
            this.counting = recurringPayments.counted(userId).payments();
            this.steady = recurringPayments.steady(userId, counting);
            this.paidLately = recurringPayments.paidLately(userId, counting);
            this.payStopped = plan.getTakeHome() == null || counting.stream().anyMatch(PlanSuggestions::isPay)
                    ? Optional.empty()
                    : recurringPayments.payStopped(userId);
            seenRepository.findAllByUserId(userId).forEach(each -> seen.put(each.getStreamId(), each));
        }

        Changes forCheckIn(LocalDate month, boolean due) {
            Changes all = changes();
            Map<String, Place> places = places();
            Map<String, LocalDate> since = all.changes().stream().anyMatch(PlanChanges::isNewAmount)
                    ? recurringPayments.since(userId, counting)
                    : Map.of();
            List<Change> asked = new ArrayList<>();
            for (Change change : all.changes()) {
                if (change.type() == Type.PAY_STOPPED) {
                    asked.add(change);
                } else if (!isNewAmount(change)) {
                    if (due) {
                        asked.add(change);
                    }
                } else {
                    List<RecurringPayment> payments = change.type() == Type.PAY
                            ? counting.stream().filter(PlanSuggestions::isPay).toList()
                            : counting.stream()
                                    .filter(payment -> payment.streamId().equals(change.id()))
                                    .findFirst()
                                    .map(payment -> together(payment, places))
                                    .orElse(List.of());
                    if (isUrgent(change) || due && hasLasted(payments, since, month)) {
                        asked.add(change.since(payments.stream()
                                .map(payment -> since.get(payment.streamId()))
                                .filter(Objects::nonNull)
                                .max(Comparator.naturalOrder())
                                .filter(date -> !date.isBefore(month.minusMonths(MONTHS_TO_DATE)))
                                .orElse(null)));
                    }
                }
            }
            return new Changes(all.onPlan(), asked, all.lines());
        }

        /** Whether these amounts were charged in both of the two months before. */
        private static boolean hasLasted(
                List<RecurringPayment> payments, Map<String, LocalDate> since, LocalDate month) {
            return payments.stream()
                    // A yearly bill at a new price would otherwise take two years to mention.
                    .filter(payment -> !LESS_THAN_MONTHLY.contains(String.valueOf(payment.frequency())))
                    .allMatch(payment -> since.containsKey(payment.streamId())
                            && since.get(payment.streamId()).isBefore(month.minusMonths(1)));
        }

        Changes changes() {
            Map<String, Place> places = places();
            List<Change> changes = new ArrayList<>();
            pay().ifPresent(changes::add);
            stoppedPay().ifPresent(changes::add);
            List<OnPlan> onPlan = new ArrayList<>();
            for (RecurringPayment payment : counting) {
                Place place = places.get(payment.streamId());
                if (place != null) {
                    onPlan.add(new OnPlan(payment.streamId(), place.line().getBucket(), place.line().getName()));
                    if (isFirst(payment, places)) {
                        amount(payment, place, places).ifPresent(changes::add);
                    }
                } else if (PlanSuggestions.isBill(payment) && isFirst(payment, places)
                        && isNews(together(payment, places))) {
                    changes.add(add(payment, places));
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
         * user may have typed a bill in themselves. Failing that, it's with another payment to
         * the same payee, or part of what its line already sets aside.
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
            for (RecurringPayment payment : counting) {
                if (PlanSuggestions.isBill(payment) && !places.containsKey(payment.streamId())) {
                    counting.stream()
                            .filter(other -> places.containsKey(other.streamId()) && isSameBill(payment, other))
                            .findFirst()
                            .ifPresent(other -> places.put(payment.streamId(), places.get(other.streamId())));
                }
            }
            Map<String, Place> covered = new HashMap<>();
            for (RecurringPayment payment : counting) {
                if (PlanSuggestions.isBill(payment) && !places.containsKey(payment.streamId())) {
                    ownAmount(payment)
                            .filter(line -> line.getAmount().compareTo(monthlyAmount(together(payment, places))) >= 0)
                            .ifPresent(line -> covered.put(payment.streamId(), new Place(line, null)));
                }
            }
            places.putAll(covered);
            return places;
        }

        /** The line a bill belongs on, when the user gave it an amount of its own. */
        private Optional<SpendingPlanLine> ownAmount(RecurringPayment payment) {
            return PlanSuggestions.isOnALine(payment)
                    ? line(payment.planBucket(), payment.planLine())
                            .filter(line -> line.getItems().isEmpty() && line.getAmount() != null
                                    && line.getAmount().signum() > 0)
                    : Optional.empty();
        }

        /** Plaid can report one bill paid twice a month as two monthly ones. */
        private static boolean isSameBill(RecurringPayment a, RecurringPayment b) {
            return a.streamId().equals(b.streamId()) || a.payee() != null && a.payee().equals(b.payee())
                    && PlanSuggestions.item(a).name().equalsIgnoreCase(PlanSuggestions.item(b).name());
        }

        /**
         * The payments that are one bill with this one, always in the same order: those at the
         * same place on the plan, or those to the same payee that aren't on it.
         */
        private List<RecurringPayment> together(RecurringPayment payment, Map<String, Place> places) {
            Place place = places.get(payment.streamId());
            return counting.stream()
                    .filter(other -> place == null
                            ? PlanSuggestions.isBill(other) && !places.containsKey(other.streamId())
                                    && isSameBill(payment, other)
                            : other.streamId().equals(payment.streamId())
                                    || place.item() != null && places.containsKey(other.streamId())
                                    && places.get(other.streamId()).item() == place.item())
                    // The one the plan has by its id leads, so that's the id the change goes by.
                    .sorted(Comparator.comparing((RecurringPayment other) -> place == null || place.item() == null
                                    || !isIdOf(place.item().getStreamId(), other))
                            .thenComparing(RecurringPayment::streamId))
                    .toList();
        }

        private boolean isFirst(RecurringPayment payment, Map<String, Place> places) {
            return together(payment, places).get(0).streamId().equals(payment.streamId());
        }

        private static BigDecimal monthlyAmount(List<RecurringPayment> together) {
            return together.stream()
                    .map(PlanSuggestions::monthlyAmount)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
        }

        /** What a payment comes to in a month, with the others that are one bill with it. */
        BigDecimal monthlyAmount(RecurringPayment payment) {
            return monthlyAmount(together(payment, places()));
        }

        private boolean isSteady(List<RecurringPayment> payments) {
            return payments.stream().allMatch(payment -> steady.contains(payment.streamId()));
        }

        /** Whether recent charges show these payments coming to what they're said to in a month. */
        private boolean isBackedUp(List<RecurringPayment> payments) {
            Map<Object, BigDecimal> charged = new HashMap<>();
            for (RecurringPayment payment : payments) {
                RecurringFrequency lately = payment.payee() == null ? null : paidLately.get(payment.payee());
                if (lately == null) {
                    charged.merge(payment.streamId(), PlanSuggestions.monthlyAmount(payment), BigDecimal::add);
                } else {
                    // Its dates already cover every payment to the payee.
                    charged.put(payment.payee(), PlanSuggestions.monthlyAmount(payment, lately.name()));
                }
            }
            return !moved(charged.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add), monthlyAmount(payments));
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

        /** Whether a bill's amount hasn't been settled yet, or has moved since it was. */
        private boolean isNews(List<RecurringPayment> together) {
            BigDecimal settled = together.stream()
                    .map(payment -> seen.get(payment.streamId()))
                    .filter(each -> each != null && each.getMonthlyAmount() != null)
                    .map(PlanBillSeen::getMonthlyAmount)
                    .findFirst()
                    .orElse(null);
            return settled == null
                    || isSteady(together) && isBackedUp(together) && moved(settled, monthlyAmount(together));
        }

        private Optional<Change> amount(RecurringPayment payment, Place place, Map<String, Place> places) {
            List<RecurringPayment> together = together(payment, places);
            BigDecimal now = monthlyAmount(together);
            if (place.item() == null || !moved(place.item().getAmount(), now)
                    || !isSteady(together) || !isBackedUp(together) || !isNews(together)) {
                return Optional.empty();
            }
            return Optional.of(new Change(payment.streamId(), Type.AMOUNT, PlanSuggestions.item(payment).name(),
                    place.line().getBucket(), place.line().getName(), now, place.item().getAmount(), null, null,
                    payment.category(), payment.categoryDetailed(), null));
        }

        private Change add(RecurringPayment payment, Map<String, Place> places) {
            boolean placed = PlanSuggestions.isOnALine(payment);
            BigDecimal lineAmount = ownAmount(payment).map(SpendingPlanLine::getAmount).orElse(null);
            return new Change(payment.streamId(), Type.ADD, PlanSuggestions.item(payment).name(),
                    placed ? payment.planBucket() : null, placed ? payment.planLine() : null,
                    monthlyAmount(together(payment, places)), null, lineAmount, null,
                    payment.category(), payment.categoryDetailed(), null);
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
                                null, item.getAmount(), null, ended.get(id), null, null, null));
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
            boolean allSteady = isSteady(paychecks) && isBackedUp(paychecks);
            if (now == null || planned != null && !allSteady || !moved(planned, now)
                    || settled != null && !(allSteady && moved(settled.getMonthlyAmount(), now))) {
                return Optional.empty();
            }
            return Optional.of(new Change(TAKE_HOME, Type.PAY, null, null, null, now, planned, null, null,
                    null, null, null));
        }

        /** Goes by the day pay last came, so pay that starts and stops again is a new one. */
        private Optional<Change> stoppedPay() {
            return payStopped
                    .map(last -> new Change(TAKE_HOME + "-stopped:" + last, Type.PAY_STOPPED, null, null, null, null,
                            plan.getTakeHome(), null, null, null, null, last))
                    .filter(change -> !seen.containsKey(change.id()));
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
                    .map(payment -> add(payment, places));
        }

        /** Returns false when the bill has no line to go on. */
        private boolean accept(Change change, Answer answer) {
            switch (change.type()) {
                case PAY_STOPPED -> {
                    return false;
                }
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
            if (!saves) {
                return;
            }
            PlanBillSeen row = seen.computeIfAbsent(id, key -> new PlanBillSeen(userId, key));
            row.setMonthlyAmount(monthlyAmount);
            seenRepository.save(row);
        }

        void forget(String id) {
            PlanBillSeen row = saves ? seen.remove(id) : null;
            if (row != null) {
                seenRepository.delete(row);
            }
        }
    }
}
