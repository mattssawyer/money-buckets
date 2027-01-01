package dev.matthewsawyer.finance_dashboard.plan;

import dev.matthewsawyer.finance_dashboard.model.RecurringKind;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlan;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanBucket;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanItem;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanLine;
import dev.matthewsawyer.finance_dashboard.model.User;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.Answer;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.Change;
import dev.matthewsawyer.finance_dashboard.plan.PlanChanges.Type;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayment;
import dev.matthewsawyer.finance_dashboard.recurring.RecurringPayments;
import dev.matthewsawyer.finance_dashboard.repository.SpendingPlanRepository;
import dev.matthewsawyer.finance_dashboard.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@SpringBootTest(properties = {
        "PLAID_CLIENT_ID=test-client-id",
        "PLAID_SANDBOX_SECRET=test-secret"
})
@Transactional
class PlanCheckInsTests {

    private static final SpendingPlanBucket FIXED = SpendingPlanBucket.FIXED_COSTS;

    /** The month after the plan was made. */
    private static final LocalDate MONTH = LocalDate.now().withDayOfMonth(1).plusMonths(1);

    @Autowired private PlanChanges planChanges;
    @Autowired private PlanCheckIns planCheckIns;
    @Autowired private SpendingPlanRepository plans;
    @Autowired private UserRepository users;
    @Autowired private EntityManager entityManager;
    @MockitoBean private RecurringPayments recurringPayments;

    private UUID userId;

    @BeforeEach
    void setUp() {
        userId = users.saveAndFlush(new User("check-in-test-user")).getId();
        when(recurringPayments.ended(eq(userId), any())).thenReturn(Map.of());
        counting(Map.of(), netflix("17.99"), pay("2500"));
        plan("5000", line("Subscriptions", null, item("Netflix", "17.99", "netflix")), line("Phone", "60"));
    }

    @Test
    void waitsForTheMonthAfterThePlanWasMade() {
        charging(netflix("19.99"), since("netflix", 3));
        assertFalse(planCheckIns.find(userId, MONTH.minusMonths(1)).orElseThrow().due());
        assertEquals(List.of(), planCheckIns.find(userId, MONTH.minusMonths(1)).orElseThrow().changes());

        assertTrue(checkIn().due());
        assertEquals(List.of("netflix"), ids());
        assertTrue(planCheckIns.find(UUID.randomUUID(), MONTH).isEmpty());
    }

    @Test
    void waitsUntilANewAmountHasLastedTwoMonths() {
        // First charged in the month before.
        charging(netflix("19.99"), Map.of("netflix", MONTH.minusMonths(1)));
        assertEquals(List.of(), ids());

        charging(netflix("19.99"), Map.of("netflix", MONTH.minusMonths(1).minusDays(1)));
        assertEquals(MONTH.minusMonths(1).minusDays(1), checkIn().changes().get(0).since());
    }

    @Test
    void doesNotMakeAYearlyPriceWaitTwoYears() {
        RecurringPayment yearly = payment("netflix", "Netflix", new BigDecimal("300"), "ANNUALLY", "Subscriptions");
        charging(yearly, Map.of());
        assertEquals(List.of("netflix"), ids());
    }

    @Test
    void takesEverythingAtOnceAndIsDoneForTheMonth() {
        charging(netflix("19.99"), since("netflix", 3), bill("gym", "Gym Co", "28", "Gym"));
        List<Answer> answers = List.of(yes("netflix", Type.AMOUNT), yes("gym", Type.ADD));

        assertAmount("4922.01", checkIn().guiltFree());
        assertAmount("4892.01", planCheckIns.preview(userId, answers).orElseThrow());
        reload();
        assertEquals(List.of("Netflix 17.99"), describe("Subscriptions"), "a preview changes nothing");
        assertEquals(List.of("netflix", "gym"), ids());

        PlanCheckIns.CheckIn done = planCheckIns.finish(userId, MONTH, answers).orElseThrow();
        assertFalse(done.due());
        assertTrue(done.canUndo());
        assertAmount("4892.01", done.guiltFree());
        reload();
        assertEquals(List.of("Netflix 19.99"), describe("Subscriptions"));
        assertThrows(PlanCheckIns.NotOpenException.class, () -> planCheckIns.finish(userId, MONTH, List.of()));
        assertTrue(planCheckIns.find(userId, MONTH.plusMonths(1)).orElseThrow().due());
    }

    @Test
    void doesNotAskAgainAboutWhatWasSkipped() {
        charging(netflix("19.99"), since("netflix", 3));
        planCheckIns.finish(userId, MONTH, List.of(no("netflix", Type.AMOUNT)));
        reload();

        assertEquals(List.of("Netflix 17.99"), describe("Subscriptions"));
        assertEquals(List.of(), planCheckIns.find(userId, MONTH.plusMonths(1)).orElseThrow().changes());
    }

    @Test
    void undoPutsEverythingBack() {
        charging(netflix("19.99"), since("netflix", 3), bill("gym", "Gym Co", "28", "Gym"));
        planCheckIns.finish(userId, MONTH, List.of(yes("netflix", Type.AMOUNT), no("gym", Type.ADD)));
        reload();

        PlanCheckIns.CheckIn undone = planCheckIns.undo(userId, MONTH).orElseThrow();
        reload();

        assertTrue(undone.due());
        assertEquals(List.of("Netflix 17.99"), describe("Subscriptions"));
        assertEquals(List.of("netflix", "gym"), ids());
        assertEquals(List.of("Subscriptions", "Phone"),
                plan().getLines().stream().map(SpendingPlanLine::getName).toList());
        assertThrows(PlanCheckIns.NotOpenException.class, () -> planCheckIns.undo(userId, MONTH));
    }

    @Test
    void cannotUndoOnceThePlanWasChangedAgain() {
        charging(netflix("19.99"), since("netflix", 3));
        planCheckIns.finish(userId, MONTH, List.of(yes("netflix", Type.AMOUNT)));
        planChanges.planSaved(userId, PlanChanges.Before.of(plan()), List.of());
        reload();

        assertFalse(checkIn().canUndo());
        assertThrows(PlanCheckIns.NotOpenException.class, () -> planCheckIns.undo(userId, MONTH));
    }

    @Test
    void changesNothingWhenOneAnswerIsOutOfDate() {
        charging(netflix("19.99"), since("netflix", 3));
        assertThrows(PlanChanges.OutdatedChangeException.class, () -> planCheckIns.finish(userId, MONTH,
                List.of(new Answer("netflix", Type.AMOUNT, true, new BigDecimal("18.99"), null, null))));
        assertTrue(checkIn().due());
    }

    @Test
    void saysRightAwayWhenPayDropsALot() {
        LocalDate notDue = MONTH.minusMonths(1);
        counting(Map.of(), netflix("17.99"), pay("2000"));
        assertEquals(List.of(), planCheckIns.find(userId, notDue).orElseThrow().changes());

        counting(Map.of(), netflix("17.99"), pay("1500"));
        Change change = planCheckIns.find(userId, notDue).orElseThrow().changes().get(0);
        assertEquals(Type.PAY, change.type());
        assertAmount("3000", change.amount());
    }

    @Test
    void saysOnceWhenPayStops() {
        LocalDate notDue = MONTH.minusMonths(1);
        LocalDate last = notDue.minusDays(30);
        when(recurringPayments.payStopped(userId)).thenReturn(Optional.of(last));
        assertEquals(List.of(), planCheckIns.find(userId, notDue).orElseThrow().changes(), "pay still comes");

        counting(Map.of(), netflix("17.99"));
        Change change = planCheckIns.find(userId, notDue).orElseThrow().changes().get(0);
        assertEquals(Type.PAY_STOPPED, change.type());
        assertEquals(last, change.since());

        planChanges.answer(userId, List.of(new Answer(change.id(), Type.PAY_STOPPED, false, null, null, null)));
        assertEquals(List.of(), planCheckIns.find(userId, notDue).orElseThrow().changes());
        assertAmount("5000", plan().getTakeHome());
    }

    private PlanCheckIns.CheckIn checkIn() {
        return planCheckIns.find(userId, MONTH).orElseThrow();
    }

    private List<String> ids() {
        return checkIn().changes().stream().map(Change::id).toList();
    }

    private static Answer yes(String id, Type type) {
        return new Answer(id, type, true, null, null, null);
    }

    private static Answer no(String id, Type type) {
        return new Answer(id, type, false, null, null, null);
    }

    private static Map<String, LocalDate> since(String id, int months) {
        return Map.of(id, MONTH.minusMonths(months));
    }

    /** These bills, and the pay the plan has. */
    private void charging(RecurringPayment first, Map<String, LocalDate> since, RecurringPayment... rest) {
        counting(since, Stream.concat(Stream.of(first), Stream.concat(Stream.of(rest), Stream.of(pay("2500"))))
                .toArray(RecurringPayment[]::new));
    }

    private void counting(Map<String, LocalDate> since, RecurringPayment... payments) {
        when(recurringPayments.counted(userId)).thenReturn(new RecurringPayments.Counted(List.of(payments), 0));
        when(recurringPayments.steady(eq(userId), any())).thenReturn(
                Stream.of(payments).map(RecurringPayment::streamId).collect(Collectors.toSet()));
        when(recurringPayments.since(eq(userId), any())).thenReturn(since);
    }

    private static RecurringPayment netflix(String amount) {
        return bill("netflix", "Netflix", amount, "Subscriptions");
    }

    private static RecurringPayment verizon(String id, String amount) {
        return bill(id, "Verizon", amount, "Phone");
    }

    private static RecurringPayment bill(String id, String name, String amount, String line) {
        return payment(id, name, new BigDecimal(amount), "MONTHLY", line);
    }

    private static RecurringPayment pay(String amount) {
        return payment("pay", "Acme Payroll", new BigDecimal(amount).negate(), "SEMI_MONTHLY", null);
    }

    private static RecurringPayment payment(String id, String name, BigDecimal amount, String frequency, String line) {
        boolean inflow = amount.signum() < 0;
        return new RecurringPayment(id, "checking", name, name, amount, "USD", frequency, false, null, null,
                inflow, null, null, 100, line == null ? null : FIXED, line,
                inflow ? RecurringKind.PAYCHECK : RecurringKind.BILL, name.toLowerCase(),
                RecurringPayment.Source.DETECTED);
    }

    private void plan(String takeHome, SpendingPlanLine... lines) {
        SpendingPlan plan = plans.findByUserId(userId).orElseGet(() -> new SpendingPlan(userId));
        plan.replace(null, new BigDecimal(takeHome), null, BigDecimal.ZERO, List.of(lines));
        plans.saveAndFlush(plan);
        entityManager.clear();
    }

    private static SpendingPlanLine line(String name, String amount, SpendingPlanItem... items) {
        return new SpendingPlanLine(FIXED, name, amount == null ? null : new BigDecimal(amount), false, null,
                List.of(items));
    }

    private static SpendingPlanItem item(String name, String amount, String streamId) {
        return new SpendingPlanItem(name, new BigDecimal(amount), streamId);
    }

    private void reload() {
        entityManager.flush();
        entityManager.clear();
    }

    private SpendingPlan plan() {
        return plans.findByUserId(userId).orElseThrow();
    }

    private List<String> describe(String line) {
        return plan().getLines().stream().filter(each -> each.getName().equals(line)).findFirst().orElseThrow()
                .getItems().stream()
                .map(item -> item.getName() + " " + item.getAmount().setScale(2))
                .toList();
    }

    private static void assertAmount(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual), "expected " + expected + " but was " + actual);
    }
}
