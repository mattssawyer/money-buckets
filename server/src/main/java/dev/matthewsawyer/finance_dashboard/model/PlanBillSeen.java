package dev.matthewsawyer.finance_dashboard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * What a recurring payment came to in a month when the user last settled it against their spending
 * plan. A change to it is only suggested once the amount moves from here.
 */
@Entity
@Table(name = "plan_bills_seen")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PlanBillSeen {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    /** The payment's stream id, or {@code take-home} for the user's pay. */
    @Column(name = "stream_id", nullable = false, updatable = false)
    private String streamId;

    /** Null when the user ignored that the payment stopped. */
    @Setter
    @Column(name = "monthly_amount", precision = 19, scale = 4)
    private BigDecimal monthlyAmount;

    public PlanBillSeen(UUID userId, String streamId) {
        this.userId = userId;
        this.streamId = streamId;
    }
}
