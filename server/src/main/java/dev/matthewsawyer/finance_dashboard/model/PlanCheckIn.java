package dev.matthewsawyer.finance_dashboard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.UUID;

/** The last month the user went through the changes to their spending plan. */
@Entity
@Table(name = "plan_check_ins")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PlanCheckIn {

    @Id
    @Column(name = "user_id")
    private UUID userId;

    /** The first of the month; null when the only check-in was undone. */
    @Column(name = "checked_month")
    private LocalDate month;

    /** What undoing it puts back, as JSON; null when it can't be undone any more. */
    @Column(name = "before_check_in", columnDefinition = "text")
    private String before;

    public PlanCheckIn(UUID userId) {
        this.userId = userId;
    }

    public void finish(LocalDate month, String before) {
        this.month = month;
        this.before = before;
    }

    /** The plan has been changed since, which undoing the check-in would lose. */
    public void keep() {
        this.before = null;
    }
}
