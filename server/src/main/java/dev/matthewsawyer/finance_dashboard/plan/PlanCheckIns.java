package dev.matthewsawyer.finance_dashboard.plan;

import dev.matthewsawyer.finance_dashboard.model.PlanCheckIn;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlan;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.Answer;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.Change;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.LineName;
import dev.matthewsawyer.finance_dashboard.repository.PlanCheckInRepository;
import dev.matthewsawyer.finance_dashboard.repository.SpendingPlanRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Asks about changes to the plan once a month, all together, so keeping it current takes one tap.
 * Until the user answers, the plan stays as it is. Only pay that dropped a lot or stopped is
 * brought up right away, since the rest of the plan depends on it.
 */
@Service
public class PlanCheckIns {

    private final SpendingPlanRepository planRepository;
    private final PlanCheckInRepository checkInRepository;
    private final PlanChanges planChanges;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public PlanCheckIns(
            SpendingPlanRepository planRepository,
            PlanCheckInRepository checkInRepository,
            PlanChanges planChanges,
            ObjectMapper objectMapper,
            Clock clock
    ) {
        this.planRepository = planRepository;
        this.checkInRepository = checkInRepository;
        this.planChanges = planChanges;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    /**
     * @param due whether the month's check-in is still to be done
     * @param changes what to ask about; when it isn't due, only what can't wait
     * @param lines the plan's lines, for a bill the user has to place
     * @param guiltFree what the plan as it is leaves for guilt-free spending, or null without pay
     * @param canUndo whether the month's check-in can still be undone
     */
    public record CheckIn(
            LocalDate month,
            boolean due,
            List<Change> changes,
            List<LineName> lines,
            BigDecimal guiltFree,
            boolean canUndo
    ) {
    }

    /** What undoing a check-in puts back. */
    private record Before(LocalDate month, PlanSnapshot plan, List<PlanChanges.Seen> seen) {
    }

    /** There's nothing to answer or undo, as another device may have done it already. */
    public static class NotOpenException extends RuntimeException {
        NotOpenException() {
            super("The check-in isn't open");
        }
    }

    /**
     * Empty when the user has no plan.
     *
     * @param month the first of the month it is for the user
     */
    @Transactional(readOnly = true)
    public Optional<CheckIn> find(UUID userId, LocalDate month) {
        return planRepository.findByUserId(userId).map(plan -> view(plan, month));
    }

    /** What the plan would leave for guilt-free spending with these answers, changing nothing. */
    @Transactional(readOnly = true)
    public Optional<BigDecimal> preview(UUID userId, List<Answer> answers) {
        return planRepository.findByUserId(userId)
                .flatMap(plan -> Optional.ofNullable(guiltFree(planChanges.preview(plan, answers))));
    }

    /**
     * Applies the answers and is done for the month, or does neither.
     *
     * @throws PlanChanges.OutdatedChangeException when a change isn't what the user was shown
     * @throws NotOpenException when the month is done already
     */
    @Transactional
    public Optional<CheckIn> finish(UUID userId, LocalDate month, List<Answer> answers) {
        return planRepository.findByUserId(userId).map(plan -> {
            PlanCheckIn checkIn = checkInRepository.findById(userId).orElseGet(() -> new PlanCheckIn(userId));
            if (!isDue(plan, checkIn, month)) {
                throw new NotOpenException();
            }
            String before = answers.isEmpty() ? null : objectMapper.writeValueAsString(new Before(
                    checkIn.getMonth(), PlanSnapshot.of(plan),
                    planChanges.seen(userId, answers.stream().map(Answer::id).toList())));
            if (!answers.isEmpty()) {
                planChanges.answer(userId, answers);
            }
            checkIn.finish(month, before);
            checkInRepository.saveAndFlush(checkIn);
            return view(plan, month);
        });
    }

    /** Puts the plan back as it was before the month's check-in, which is then due again. */
    @Transactional
    public Optional<CheckIn> undo(UUID userId, LocalDate month) {
        return planRepository.findByUserId(userId).map(plan -> {
            PlanCheckIn checkIn = checkInRepository.findById(userId)
                    .filter(each -> month.equals(each.getMonth()) && each.getBefore() != null)
                    .orElseThrow(NotOpenException::new);
            Before before = objectMapper.readValue(checkIn.getBefore(), Before.class);
            before.plan().restore(plan);
            planRepository.saveAndFlush(plan);
            planChanges.restore(userId, before.seen());
            checkIn.finish(before.month(), null);
            checkInRepository.saveAndFlush(checkIn);
            return view(plan, month);
        });
    }

    private CheckIn view(SpendingPlan plan, LocalDate month) {
        PlanCheckIn checkIn = checkInRepository.findById(plan.getUserId()).orElse(null);
        boolean due = isDue(plan, checkIn, month);
        PlanChanges.Changes changes = planChanges.forCheckIn(plan, month, due);
        return new CheckIn(month, due, changes.changes(), changes.lines(), guiltFree(plan),
                checkIn != null && month.equals(checkIn.getMonth()) && checkIn.getBefore() != null);
    }

    /** A plan made this month is current, so its first check-in is the next month's. */
    private boolean isDue(SpendingPlan plan, PlanCheckIn checkIn, LocalDate month) {
        LocalDate last = checkIn != null && checkIn.getMonth() != null
                ? checkIn.getMonth()
                : plan.getCreatedAt().atZone(clock.getZone()).toLocalDate().withDayOfMonth(1);
        return last.isBefore(month);
    }

    private static BigDecimal guiltFree(SpendingPlan plan) {
        return PlanEvaluation.of(plan.getTakeHome(), plan.getFixedCostBufferPercent(), plan.getLines())
                .guiltFree().amount();
    }
}
