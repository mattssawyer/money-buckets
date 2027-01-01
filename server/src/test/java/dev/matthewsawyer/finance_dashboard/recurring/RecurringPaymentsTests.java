package dev.matthewsawyer.finance_dashboard.recurring;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertFalse;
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

    private static boolean steady(String amount, String... charged) {
        return RecurringPayments.isSteady(
                new BigDecimal(amount), Stream.of(charged).map(BigDecimal::new).toList());
    }
}
