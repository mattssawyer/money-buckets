package dev.matthewsawyer.finance_dashboard.repository;

import dev.matthewsawyer.finance_dashboard.model.PlanCheckIn;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface PlanCheckInRepository extends JpaRepository<PlanCheckIn, UUID> {
}
