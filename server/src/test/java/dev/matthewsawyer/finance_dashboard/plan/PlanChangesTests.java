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
import dev.matthewsawyer.finance_dashboard.recurring.RecurringCandidate;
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
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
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
class PlanChangesTests {

    private static final SpendingPlanBucket FIXED = SpendingPlanBucket.FIXED_COSTS;

    @Autowired private PlanChanges planChanges;
    @Autowired private SpendingPlanRepository plans;
    @Autowired private UserRepository users;
    @Autowired private EntityManager entityManager;
    @MockitoBean private RecurringPayments recurringPayments;

    private UUID userId;

    @BeforeEach
    void setUp() {
        userId = users.saveAndFlush(new User("plan-changes-test-user")).getId();
        when(recurringPayments.ended(eq(userId), any())).thenReturn(Map.of());
        steadily(netflix("17.99"), pay("2500"));
        plan("5000", line("Subscriptions", null, item("Netflix", "17.99", "netflix")), line("Phone", "60"));
    }

    @Test
    void hasNothingToSayWithoutAPlan() {
        assertTrue(planChanges.find(UUID.randomUUID()).isEmpty());
    }

    @Test
    void suggestsNothingWhileThePlanMatches() {
        assertEquals(List.of(), changes());
        assertEquals(List.of(new PlanChanges.OnPlan("netflix", FIXED, "Subscriptions")),
                planChanges.find(userId).orElseThrow().onPlan());
    }

    @Test
    void suggestsAPriceRiseAndTakesItWhenAccepted() {
        steadily(netflix("19.99"), pay("2500"));

        Change change = onlyChange();
        assertEquals(Type.AMOUNT, change.type());
        assertAmount("17.99", change.planAmount());
        assertAmount("19.99", change.amount());

        accept(change);

        assertEquals(List.of(), changes());
        assertAmount("19.99", items("Subscriptions").get(0).getAmount());
    }

    @Test
    void staysQuietAboutAnIgnoredPriceUntilItMovesAgain() {
        steadily(netflix("19.99"), pay("2500"));
        ignore(onlyChange());
        assertEquals(List.of(), changes());
        assertAmount("17.99", items("Subscriptions").get(0).getAmount());

        steadily(netflix("22.99"), pay("2500"));
        assertAmount("22.99", onlyChange().amount());
    }

    @Test
    void doesNotSuggestABillThatVaries() {
        when(recurringPayments.counted(userId)).thenReturn(new RecurringPayments.Counted(
                List.of(netflix("24.10"), pay("2500")), 0));
        when(recurringPayments.steady(eq(userId), any())).thenReturn(Set.of("pay"));

        assertEquals(List.of(), changes());
    }

    @Test
    void addsABillOutOfWhatItsLineAlreadyHas() {
        steadily(netflix("17.99"), verizon("verizon", "55"), pay("2500"));

        Change change = onlyChange();
        assertEquals(Type.ADD, change.type());
        assertEquals("Phone", change.line());
        assertAmount("60", change.lineAmount());
        accept(change);

        assertEquals(List.of("Verizon 55.00", "Other 5.00"), describe("Phone"));
        assertEquals(List.of(), changes());

        planChanges.undo(userId, "verizon", true);
        reload();
        assertEquals(List.of(), describe("Phone"));
        assertAmount("60", lineNamed("Phone").getAmount());
        assertEquals(Type.ADD, onlyChange().type());
    }

    @Test
    void addsALineThePlanDoesNotHaveAndTakesItAwayOnUndo() {
        RecurringPayment gym = bill("gym", "Gym Co", "89", "Gym");
        steadily(netflix("17.99"), gym, pay("2500"));
        accept(onlyChange());
        assertEquals(List.of("Gym Co 89.00"), describe("Gym"));

        planChanges.undo(userId, "gym", true);
        reload();
        assertEquals(List.of("Subscriptions", "Phone"),
                plan().getLines().stream().map(SpendingPlanLine::getName).toList());
    }

    @Test
    void waitsForALineWhenABillHasNone() {
        steadily(netflix("17.99"), bill("mystery", "Mystery", "10", null), pay("2500"));
        accept(onlyChange());
        assertEquals("mystery", onlyChange().id());
        assertNull(onlyChange().line());

        planChanges.answer(userId, List.of(
                new Answer("mystery", Type.ADD, true, null, FIXED, "Subscriptions")));
        reload();
        assertEquals(List.of("Netflix 17.99", "Mystery 10.00"), describe("Subscriptions"));
    }

    @Test
    void canStillAddABillThatWasIgnored() {
        steadily(netflix("17.99"), verizon("verizon", "55"), pay("2500"));
        ignore(onlyChange());
        assertEquals(List.of(), changes());

        planChanges.answer(userId, List.of(new Answer("verizon", Type.ADD, true, null, null, null)));
        reload();
        assertEquals(2, items("Phone").size());
    }

    @Test
    void knowsABillUnderANewIdOrTypedInByHand() {
        plan("5000", line("Subscriptions", null, item("Netflix", "17.99", "old-id")),
                line("Phone", null, item("verizon", "55", null)), line("Gym Co", "89"));
        steadily(netflix("17.99"), verizon("verizon", "55"), bill("gym", "Gym Co", "89", "Gym"), pay("2500"));

        assertEquals(List.of(), changes());
        assertEquals(3, planChanges.find(userId).orElseThrow().onPlan().size());
    }

    @Test
    void knowsABillFromBeforePlaidDetectedIt() {
        plan("5000", line("Subscriptions", null, item("NFLX", "17.99",
                RecurringCandidate.streamId(RecurringKind.BILL, "netflix"))));
        steadily(netflix("17.99"), pay("2500"));

        assertEquals(List.of(), changes());
    }

    @Test
    void suggestsTakingOffABillThatStopped() {
        steadily(pay("2500"));
        assertEquals(List.of(), changes(), "a bill that only went missing isn't known to have stopped");

        when(recurringPayments.ended(eq(userId), any()))
                .thenReturn(Map.of("netflix", RecurringPayments.Ended.STOPPED));
        Change change = onlyChange();
        assertEquals(Type.REMOVE, change.type());

        ignore(change);
        assertEquals(List.of(), changes());

        planChanges.undo(userId, "netflix", false);
        accept(onlyChange());
        assertEquals(List.of(), describe("Subscriptions"));
        assertNull(lineNamed("Subscriptions").getAmount());
    }

    @Test
    void suggestsNewPay() {
        steadily(netflix("17.99"), pay("2600"));
        Change change = onlyChange();
        assertEquals(PlanChanges.TAKE_HOME, change.id());
        assertAmount("5200", change.amount());

        accept(change);
        assertAmount("5200", plan().getTakeHome());
        assertEquals(List.of(), changes());
    }

    @Test
    void appliesAllAnswersOrNone() {
        steadily(netflix("19.99"), pay("2600"));

        assertThrows(PlanChanges.OutdatedChangeException.class, () -> planChanges.answer(userId, List.of(
                new Answer("netflix", Type.AMOUNT, true, new BigDecimal("18.99"), null, null))));
        assertAmount("17.99", items("Subscriptions").get(0).getAmount());
    }

    @Test
    void savingThePlanSettlesOnlyWhatTheUserDecided() {
        steadily(netflix("19.99"), verizon("verizon", "55"), bill("gym", "Gym Co", "89", "Gym"), pay("2500"));
        PlanChanges.Before before = PlanChanges.Before.of(plan());

        // Gym was offered and left out. Netflix and Verizon weren't touched.
        planChanges.planSaved(userId, before, List.of("gym"));
        assertEquals(Set.of("netflix", "verizon"), changes().stream().map(Change::id).collect(Collectors.toSet()));

        // Taking Netflix off settles it, too.
        plan("5000", line("Phone", "60"));
        planChanges.planSaved(userId, before, List.of());
        assertEquals(List.of("verizon"), changes().stream().map(Change::id).toList());
    }

    private void steadily(RecurringPayment... payments) {
        when(recurringPayments.counted(userId))
                .thenReturn(new RecurringPayments.Counted(List.of(payments), 0));
        when(recurringPayments.steady(eq(userId), any())).thenReturn(
                Stream.of(payments).map(RecurringPayment::streamId).collect(Collectors.toSet()));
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

    private void accept(Change change) {
        answer(change, true);
    }

    private void ignore(Change change) {
        answer(change, false);
    }

    private void answer(Change change, boolean accepted) {
        planChanges.answer(userId, List.of(
                new Answer(change.id(), change.type(), accepted, change.amount(), null, null)));
        reload();
    }

    private void reload() {
        entityManager.flush();
        entityManager.clear();
    }

    private List<Change> changes() {
        return planChanges.find(userId).orElseThrow().changes();
    }

    private Change onlyChange() {
        List<Change> changes = changes();
        assertEquals(1, changes.size(), changes.toString());
        return changes.get(0);
    }

    private SpendingPlan plan() {
        return plans.findByUserId(userId).orElseThrow();
    }

    private SpendingPlanLine lineNamed(String name) {
        return plan().getLines().stream().filter(line -> line.getName().equals(name)).findFirst().orElseThrow();
    }

    private List<SpendingPlanItem> items(String line) {
        return lineNamed(line).getItems();
    }

    private List<String> describe(String line) {
        return items(line).stream()
                .map(item -> item.getName() + " " + item.getAmount().setScale(2))
                .toList();
    }

    private static void assertAmount(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual), "expected " + expected + " but was " + actual);
    }
}
