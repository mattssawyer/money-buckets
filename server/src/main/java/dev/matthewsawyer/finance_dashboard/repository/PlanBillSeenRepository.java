package dev.matthewsawyer.finance_dashboard.repository;

import dev.matthewsawyer.finance_dashboard.model.PlanBillSeen;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface PlanBillSeenRepository extends JpaRepository<PlanBillSeen, UUID> {

    List<PlanBillSeen> findAllByUserId(UUID userId);
}
