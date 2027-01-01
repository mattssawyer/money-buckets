package dev.matthewsawyer.finance_dashboard.plan;

import dev.matthewsawyer.finance_dashboard.model.SpendingPlan;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanBucket;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanItem;
import dev.matthewsawyer.finance_dashboard.model.SpendingPlanLine;

import java.math.BigDecimal;
import java.util.List;

/** A plan as it was at one moment, to put back later or to try changes on. */
record PlanSnapshot(
        String accountId,
        BigDecimal takeHome,
        BigDecimal grossPay,
        BigDecimal fixedCostBufferPercent,
        List<Line> lines
) {

    record Line(
            SpendingPlanBucket bucket,
            String name,
            BigDecimal amount,
            boolean fromPaycheck,
            BigDecimal percentOfGross,
            List<Item> items
    ) {
    }

    record Item(String name, BigDecimal amount, String streamId) {
    }

    static PlanSnapshot of(SpendingPlan plan) {
        return new PlanSnapshot(plan.getAccountId(), plan.getTakeHome(), plan.getGrossPay(),
                plan.getFixedCostBufferPercent(), plan.getLines().stream()
                        .map(line -> new Line(line.getBucket(), line.getName(), line.getAmount(),
                                line.isFromPaycheck(), line.getPercentOfGross(), line.getItems().stream()
                                        .map(item -> new Item(item.getName(), item.getAmount(), item.getStreamId()))
                                        .toList()))
                        .toList());
    }

    void restore(SpendingPlan plan) {
        plan.replace(accountId, takeHome, grossPay, fixedCostBufferPercent, lines.stream()
                .map(line -> new SpendingPlanLine(line.bucket(), line.name(), line.amount(), line.fromPaycheck(),
                        line.percentOfGross(), line.items().stream()
                                .map(item -> new SpendingPlanItem(item.name(), item.amount(), item.streamId()))
                                .toList()))
                .toList());
    }

    /** A copy that isn't saved, and doesn't change the one it was taken of. */
    SpendingPlan copy(SpendingPlan plan) {
        SpendingPlan copy = new SpendingPlan(plan.getUserId());
        restore(copy);
        return copy;
    }
}
