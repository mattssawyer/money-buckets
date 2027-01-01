package dev.matthewsawyer.finance_dashboard.recurring;

import dev.matthewsawyer.finance_dashboard.model.PlaidRecurringStream;
import dev.matthewsawyer.finance_dashboard.model.PlaidTransaction;
import dev.matthewsawyer.finance_dashboard.model.RecurringAnswer;
import dev.matthewsawyer.finance_dashboard.model.RecurringFrequency;
import dev.matthewsawyer.finance_dashboard.model.RecurringKind;
import dev.matthewsawyer.finance_dashboard.model.RecurringMerchant;
import dev.matthewsawyer.finance_dashboard.model.RecurringPayee;
import dev.matthewsawyer.finance_dashboard.repository.PlaidRecurringStreamRepository;
import dev.matthewsawyer.finance_dashboard.spending.TrackedAccounts;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * The payments that count as recurring: Plaid's recurring streams whose payments haven't stopped
 * and whose payee the user hasn't said doesn't repeat, and the recurring candidates the user
 * confirmed. A candidate is never a payee Plaid detects (ADR 0002), so nothing counts twice.
 */
@Service
public class RecurringPayments {

    /** Charges that show how often a payee is paid lately, rather than years ago. */
    private static final int RECENT_CHARGES = 4;
    private static final int CHARGES_TO_TELL = 3;
    /** Two charges further apart than this aren't one run of a monthly bill. */
    private static final int LONGEST_GAP_DAYS = 62;
    /** Pay that stopped longer ago than this isn't news. */
    private static final int STOPPED_PAY_DAYS = 90;
    private static final String TRANSFER_IN = "TRANSFER_IN";

    private final PlaidRecurringStreamRepository streamRepository;
    private final TrackedAccounts trackedAccounts;
    private final RecurringPayees payees;
    private final RecurringCandidates candidates;
    private final Clock clock;

    public RecurringPayments(
            PlaidRecurringStreamRepository streamRepository,
            TrackedAccounts trackedAccounts,
            RecurringPayees payees,
            RecurringCandidates candidates,
            Clock clock
    ) {
        this.streamRepository = streamRepository;
        this.trackedAccounts = trackedAccounts;
        this.payees = payees;
        this.candidates = candidates;
        this.clock = clock;
    }

    /** A Plaid recurring stream with what Jev and the user said about its payee. */
    public record Detected(
            PlaidRecurringStream stream,
            int sharePercent,
            /** Null when Plaid named nobody. */
            RecurringMerchant payee,
            /** Jev's judgment of the payee, or null until it's judged. */
            RecurringPayee judged,
            /** The user's answer for the payee, or null. */
            RecurringAnswer answer
    ) {

        /** The user said the payee doesn't repeat. */
        public boolean dismissed() {
            return answer != null && !answer.isConfirmed();
        }
    }

    /** What counts as recurring in every tracked account, and how many candidates wait for an answer. */
    public record Counted(List<RecurringPayment> payments, int suggestedCandidates) {
    }

    /**
     * Plaid's recurring streams in the accounts given, at the shares given, whose payments
     * haven't stopped. Dismissed ones are included; see {@link Detected#dismissed()}.
     */
    public List<Detected> plaidStreams(UUID userId, Map<String, Integer> shares) {
        List<PlaidRecurringStream> stored = shares.isEmpty()
                ? List.of()
                : streamRepository.findAllByUserIdAndAccountIdIn(userId, shares.keySet());
        if (stored.isEmpty()) {
            return List.of();
        }
        Map<RecurringMerchant, RecurringPayee> judged = payees.judged(userId);
        Map<RecurringMerchant, RecurringAnswer> answers = candidates.answers(userId);
        LocalDate today = LocalDate.now(clock);
        List<Detected> detected = new ArrayList<>();
        for (PlaidRecurringStream stream : stored) {
            RecurringMerchant payee = RecurringMerchant.of(stream);
            RecurringAnswer answer = answers.get(payee);
            if (!stream.hasStopped(today, answer == null ? null : answer.getFrequency())) {
                detected.add(new Detected(
                        stream, shares.get(stream.getAccountId()), payee, judged.get(payee), answer));
            }
        }
        return detected;
    }

    /**
     * Every tracked account's recurring payments that count, soonest expected first, then most
     * recently paid.
     */
    public Counted counted(UUID userId) {
        List<RecurringPayment> payments = new ArrayList<>();
        for (Detected detected : plaidStreams(userId, trackedAccounts.shares(userId, null))) {
            if (!detected.dismissed()) {
                payments.add(from(detected));
            }
        }
        int suggested = 0;
        for (RecurringCandidate candidate : candidates.find(userId, null)) {
            if (candidate.status() == RecurringCandidate.Status.CONFIRMED) {
                payments.add(from(candidate));
            } else if (candidate.status() == RecurringCandidate.Status.SUGGESTED) {
                suggested++;
            }
        }
        payments.sort(Comparator
                .comparing(RecurringPayment::nextDate, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(RecurringPayment::lastDate, Comparator.nullsLast(Comparator.reverseOrder())));
        return new Counted(List.copyOf(payments), suggested);
    }

    /** Why a payment no longer counts as recurring. */
    public enum Ended {
        /** Its payments have stopped. */
        STOPPED,
        /** The user said it doesn't repeat. */
        DISMISSED
    }

    /**
     * The payments in the tracked accounts that used to count and are known to have ended, by
     * stream id. One that's missing because its bank was disconnected isn't here: that says
     * nothing about whether it's still paid.
     *
     * @param counting the payments that count now, which haven't ended
     */
    public Map<String, Ended> ended(UUID userId, List<RecurringPayment> counting) {
        Map<String, Integer> shares = trackedAccounts.shares(userId, null);
        if (shares.isEmpty()) {
            return Map.of();
        }
        Map<String, Ended> ended = new HashMap<>();
        Map<RecurringMerchant, RecurringAnswer> answers = candidates.answers(userId);
        Map<RecurringMerchant, List<PlaidTransaction>> charges = payees.charges(userId, shares.keySet());
        answers.forEach((payee, answer) -> {
            // Without charges, there's nothing to say it stopped rather than left with its bank.
            if (!answer.isConfirmed() || charges.containsKey(payee)) {
                ended.put(RecurringCandidate.streamId(payee.kind(), payee.key()),
                        answer.isConfirmed() ? Ended.STOPPED : Ended.DISMISSED);
            }
        });
        LocalDate today = LocalDate.now(clock);
        for (PlaidRecurringStream stream : streamRepository.findAllByUserIdAndAccountIdIn(userId, shares.keySet())) {
            RecurringAnswer answer = answers.get(RecurringMerchant.of(stream));
            if (answer != null && !answer.isConfirmed()) {
                ended.put(stream.getStreamId(), Ended.DISMISSED);
            } else if (stream.hasStopped(today, answer == null ? null : answer.getFrequency())) {
                ended.put(stream.getStreamId(), Ended.STOPPED);
            }
        }
        counting.forEach(payment -> ended.remove(payment.streamId()));
        return ended;
    }

    /**
     * Which payments come to a set amount each time, by stream id: the latest amount has been
     * charged twice, or what came before it was. So a price rise counts, and a power bill that's
     * different every month doesn't.
     */
    public Set<String> steady(UUID userId, List<RecurringPayment> payments) {
        Map<String, Integer> shares = trackedAccounts.shares(userId, null);
        if (shares.isEmpty() || payments.isEmpty()) {
            return Set.of();
        }
        Map<RecurringMerchant, List<PlaidTransaction>> charges = payees.charges(userId, shares.keySet());
        Set<String> steady = new HashSet<>();
        for (RecurringPayment payment : payments) {
            if (payment.kind() != null && payment.merchantKey() != null && isSteady(payment.amount(),
                    charges.getOrDefault(new RecurringMerchant(payment.kind(), payment.merchantKey()), List.of())
                            .stream().map(PlaidTransaction::getAmount).toList())) {
                steady.add(payment.streamId());
            }
        }
        return steady;
    }

    /** @param charged what the payee was paid each time, newest first */
    static boolean isSteady(BigDecimal amount, List<BigDecimal> charged) {
        if (charged.stream().filter(other -> isClose(other, amount)).count() > 1) {
            return true;
        }
        List<BigDecimal> before = charged.stream().filter(other -> !isClose(other, amount)).toList();
        return before.size() > 1 && isClose(before.get(0), before.get(1));
    }

    /**
     * How often each payee has really been paid lately, by the dates of its last few charges
     * near the payment's amount. Plaid can report pay that comes twice a month as two monthly
     * streams, and then lose one of them, which looks like half the pay. A payee with too few
     * charges to tell, or whose frequency the user set, isn't here.
     */
    public Map<RecurringMerchant, RecurringFrequency> paidLately(UUID userId, List<RecurringPayment> payments) {
        Map<String, Integer> shares = trackedAccounts.shares(userId, null);
        if (shares.isEmpty() || payments.isEmpty()) {
            return Map.of();
        }
        Map<RecurringMerchant, List<PlaidTransaction>> charges = payees.charges(userId, shares.keySet());
        Map<RecurringMerchant, RecurringFrequency> lately = new HashMap<>();
        for (RecurringPayment payment : payments) {
            RecurringMerchant payee = payment.payee();
            if (payee == null || payment.frequencySet()) {
                continue;
            }
            RecurringFrequency frequency = lately(payment.amount(), charges.getOrDefault(payee, List.of()));
            if (frequency != null) {
                lately.put(payee, frequency);
            }
        }
        return lately;
    }

    /** @param charges the payee's, newest first */
    static RecurringFrequency lately(BigDecimal amount, List<PlaidTransaction> charges) {
        List<LocalDate> dates = charges.stream()
                .filter(charge -> isWithin(10, charge.getAmount(), amount))
                .map(PlaidTransaction::getTransactionDate)
                .distinct()
                .limit(RECENT_CHARGES)
                .toList();
        return dates.size() < CHARGES_TO_TELL ? null : RecurringCandidates.frequency(dates, null);
    }

    /**
     * The day each payment was first charged its current amount, without a break since, by stream
     * id. One whose amount no charge matches isn't here.
     */
    public Map<String, LocalDate> since(UUID userId, List<RecurringPayment> payments) {
        Map<String, Integer> shares = trackedAccounts.shares(userId, null);
        if (shares.isEmpty() || payments.isEmpty()) {
            return Map.of();
        }
        Map<RecurringMerchant, List<PlaidTransaction>> charges = payees.charges(userId, shares.keySet());
        Map<String, LocalDate> since = new HashMap<>();
        for (RecurringPayment payment : payments) {
            LocalDate start = payment.payee() == null ? null
                    : since(payment.amount(), charges.getOrDefault(payment.payee(), List.of()));
            if (start != null) {
                since.put(payment.streamId(), start);
            }
        }
        return since;
    }

    /** @param charges the payee's, newest first */
    static LocalDate since(BigDecimal amount, List<PlaidTransaction> charges) {
        LocalDate start = null;
        for (PlaidTransaction charge : charges) {
            if (!isClose(charge.getAmount(), amount)) {
                continue;
            }
            LocalDate date = charge.getTransactionDate();
            if (start != null && date.isBefore(start.minusDays(LONGEST_GAP_DAYS))) {
                break;
            }
            start = date;
        }
        return start;
    }

    /**
     * The day pay last came, when every paycheck the user had is known to have stopped lately.
     * Empty while any pay still comes, even from a payee that isn't regular yet, and when pay is
     * only missing because its bank was disconnected.
     */
    public Optional<LocalDate> payStopped(UUID userId) {
        Map<String, Integer> shares = trackedAccounts.shares(userId, null);
        if (shares.isEmpty()) {
            return Optional.empty();
        }
        LocalDate today = LocalDate.now(clock);
        Map<RecurringMerchant, RecurringAnswer> answers = candidates.answers(userId);
        Set<RecurringMerchant> stopped = new HashSet<>();
        for (PlaidRecurringStream stream : streamRepository.findAllByUserIdAndAccountIdIn(userId, shares.keySet())) {
            RecurringMerchant payee = RecurringMerchant.of(stream);
            RecurringAnswer answer = answers.get(payee);
            if (!stream.isInflow() || TRANSFER_IN.equals(stream.getCategory())
                    || answer != null && !answer.isConfirmed()) {
                continue;
            }
            if (!stream.hasStopped(today, answer == null ? null : answer.getFrequency())) {
                return Optional.empty();
            }
            stopped.add(payee);
        }
        answers.forEach((payee, answer) -> {
            if (answer.isConfirmed() && payee.kind() == RecurringKind.PAYCHECK) {
                stopped.add(payee);
            }
        });
        if (stopped.isEmpty()) {
            return Optional.empty();
        }
        Map<RecurringMerchant, List<PlaidTransaction>> charges = payees.charges(userId, shares.keySet());
        LocalDate last = latest(charges, stopped::contains);
        // Money from someone new since then can be a new job.
        LocalDate other = latest(charges, payee -> payee.kind() == RecurringKind.PAYCHECK && !stopped.contains(payee));
        return last == null || last.isBefore(today.minusDays(STOPPED_PAY_DAYS)) || other != null && other.isAfter(last)
                ? Optional.empty()
                : Optional.of(last);
    }

    private static LocalDate latest(
            Map<RecurringMerchant, List<PlaidTransaction>> charges, Predicate<RecurringMerchant> payees) {
        return charges.entrySet().stream()
                .filter(each -> payees.test(each.getKey()))
                .map(each -> each.getValue().get(0).getTransactionDate())
                .max(Comparator.naturalOrder())
                .orElse(null);
    }

    /** Within 1%, since pay can differ by a few cents. */
    private static boolean isClose(BigDecimal a, BigDecimal b) {
        return isWithin(1, a, b);
    }

    private static boolean isWithin(int percent, BigDecimal a, BigDecimal b) {
        return a.subtract(b).abs().multiply(BigDecimal.valueOf(100))
                .compareTo(b.abs().multiply(BigDecimal.valueOf(percent))) <= 0;
    }

    private static RecurringPayment from(Detected detected) {
        PlaidRecurringStream stream = detected.stream();
        RecurringAnswer answer = detected.answer();
        boolean frequencySet = answer != null && answer.getFrequency() != null;
        RecurringPayee judged = detected.judged();
        RecurringMerchant payee = detected.payee();
        return new RecurringPayment(
                stream.getStreamId(),
                stream.getAccountId(),
                stream.getMerchantName(),
                stream.getDescription(),
                stream.getAmount(),
                stream.getIsoCurrencyCode(),
                frequencySet ? answer.getFrequency().name() : stream.getFrequency(),
                frequencySet,
                stream.getNextDate(),
                stream.getLastDate(),
                stream.isInflow(),
                stream.getCategory(),
                stream.getCategoryDetailed(),
                detected.sharePercent(),
                judged == null ? null : judged.getPlanBucket(),
                judged == null ? null : judged.getPlanLine(),
                payee == null ? null : payee.kind(),
                payee == null ? null : payee.key(),
                RecurringPayment.Source.DETECTED);
    }

    private static RecurringPayment from(RecurringCandidate candidate) {
        return new RecurringPayment(
                candidate.streamId(),
                candidate.accountId(),
                candidate.name(),
                candidate.name(),
                candidate.amount(),
                candidate.isoCurrencyCode(),
                candidate.frequency().name(),
                candidate.frequencySet(),
                candidate.nextDate(),
                candidate.lastDate(),
                candidate.kind() == RecurringKind.PAYCHECK,
                candidate.category(),
                candidate.categoryDetailed(),
                candidate.sharePercent(),
                candidate.planBucket(),
                candidate.planLine(),
                candidate.kind(),
                candidate.merchantKey(),
                RecurringPayment.Source.CONFIRMED);
    }
}
