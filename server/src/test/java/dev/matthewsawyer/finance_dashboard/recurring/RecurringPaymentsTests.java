package dev.matthewsawyer.finance_dashboard.recurring;

import dev.matthewsawyer.finance_dashboard.model.PlaidTransaction;
import dev.matthewsawyer.finance_dashboard.model.RecurringFrequency;
import dev.matthewsawyer.finance_dashboard.model.RecurringKind;
import dev.matthewsawyer.finance_dashboard.model.RecurringMerchant;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecurringPaymentsTests {

    @Test
    void countsAPriceRiseAsSteady() {
        assertTrue(steady("19.99", "19.99", "17.99", "17.99"));
        assertTrue(steady("19.99", "19.99", "19.99", "17.99"));
    }

    @Test
    void countsPayThatDiffersByAFewCentsAsSteady() {
        assertTrue(steady("2710.55", "2710.55", "2710.49"));
    }

    @Test
    void doesNotCountABillThatDiffersEachTime() {
        assertFalse(steady("96.31", "96.31", "88.10", "91.75", "102.40"));
    }

    @Test
    void cannotTellFromOneCharge() {
        assertFalse(steady("55", "55"));
        assertFalse(steady("55", "55", "40"));
        assertFalse(steady("55"));
    }

    @Test
    void seesPayThatComesTwiceAMonthInItsDates() {
        assertEquals(RecurringFrequency.SEMI_MONTHLY, lately("-2279.61",
                charge("-2279.61", "2026-12-31"), charge("-2276.89", "2026-12-15"),
                charge("-2276.89", "2026-11-30"), charge("-2276.89", "2026-11-13")));
    }

    @Test
    void goesByTheLastFewChargesNearTheAmount() {
        // It used to come twice a month, and a bonus isn't a paycheck.
        assertEquals(RecurringFrequency.MONTHLY, lately("-2300",
                charge("-2300", "2026-12-31"), charge("-900", "2026-12-18"), charge("-2300", "2026-11-30"),
                charge("-2300", "2026-10-31"), charge("-2300", "2026-09-30"), charge("-2300", "2026-09-15")));
    }

    @Test
    void cannotTellHowOftenFromTwoCharges() {
        assertNull(lately("64", charge("64", "2026-12-15"), charge("64", "2026-11-30")));
    }

    @Test
    void datesAnAmountFromItsFirstChargeInARow() {
        assertEquals(LocalDate.parse("2026-11-03"), RecurringPayments.since(new BigDecimal("40"), List.of(
                charge("40", "2026-12-03"), charge("40", "2026-11-03"), charge("25", "2026-10-03"),
                // The same price a year before was another run.
                charge("40", "2025-10-03"))));
        // Two subscriptions from one company.
        assertEquals(LocalDate.parse("2026-10-05"), RecurringPayments.since(new BigDecimal("2.99"), List.of(
                charge("9.99", "2026-12-20"), charge("2.99", "2026-12-05"), charge("9.99", "2026-11-20"),
                charge("2.99", "2026-11-05"), charge("2.99", "2026-10-05"))));
        assertNull(RecurringPayments.since(new BigDecimal("40"), List.of(charge("25", "2026-12-03"))));
    }

    @Test
    void oneExtraPaymentDoesNotMakeABillComeTwice() {
        RecurringMerchant payee = new RecurringMerchant(RecurringKind.BILL, "car loan");
        assertEquals(List.of(), RecurringPayments.twiceAMonth(payee, new BigDecimal("300"), List.of(
                charge("300", "2026-12-15"), charge("300", "2026-12-01"),
                charge("300", "2026-11-01"), charge("300", "2026-10-01"))));
        assertEquals(3, RecurringPayments.twiceAMonth(payee, new BigDecimal("300"), List.of(
                charge("300", "2026-12-18"), charge("300", "2026-12-03"), charge("300", "2026-11-18"))).size());
    }

    private static RecurringFrequency lately(String amount, PlaidTransaction... charges) {
        return RecurringPayments.lately(new BigDecimal(amount), List.of(charges));
    }

    private static PlaidTransaction charge(String amount, String date) {
        return new PlaidTransaction(
                date, "item", UUID.randomUUID(), "checking", new BigDecimal(amount), LocalDate.parse(date));
    }

    private static boolean steady(String amount, String... charged) {
        return RecurringPayments.isSteady(
                new BigDecimal(amount), Stream.of(charged).map(BigDecimal::new).toList());
    }
}
