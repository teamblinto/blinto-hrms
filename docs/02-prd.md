# Blinto HRMS — Product Requirements Document

**Status:** Draft for Product Owner approval  
**Framework:** Blinto AI Framework (BAF)  
**Product:** Blinto HRMS  
**URL:** https://hrms.blinto.co/  
**Repository:** `teamblinto/blinto-hrms`  
**Depends on:** `docs/01-vision.md`

## 1. Purpose

This PRD translates the approved Blinto HRMS product vision into an actionable product definition for the existing, team-built application.

This is a retrofit, not a greenfield specification. Existing implementation is evidence of current capability, but approved product requirements govern what the system should become.

Blinto HRMS is the people-management system of record and employee dashboard within Blinto OS. It owns people, time, performance and employee operations. ClickUp remains the work-execution system, while the SOP Library remains the canonical source for policies, SOPs and operating knowledge.

Principle: **Policies define the rules; HRMS implements the applicable rules.**

## 2. Product Objectives

Blinto HRMS should:

1. Give every employee one reliable place for people-related information and actions.
2. Give HR a reliable employee system of record and operational control layer.
3. Give managers scoped visibility and capabilities for the people they manage.
4. Implement approved attendance and leave policies consistently and audibly.
5. Record Blinto's performance, growth and career-development process over time.
6. Reduce parallel spreadsheets, chat coordination and individual dependency.
7. Preserve clear boundaries with ClickUp, the SOP Library and other Blinto OS systems.

## 3. Personas and Access Model

### 3.1 Employee

Every active team member has normal employee self-service access to their own permitted data and actions.

### 3.2 Manager / Team Lead

**Approved product decision:** Manager / Team Lead is an organizational relationship and scoped capability, not a fourth global RBAC role.

A manager remains an Employee account but is assigned responsibility for one or more employees through the organizational reporting structure. Manager capabilities apply only to the relevant direct or otherwise explicitly authorized reports.

Examples of manager-scoped capability include team visibility, applicable leave actions, performance reviews, development discussions and employee lifecycle actions where policy permits.

This model must not grant unrestricted HR access merely because someone manages a team.

### 3.3 HR / People Operations

HR has organization-level operational permissions required to administer employees, attendance, leave, people processes, configuration and appropriate reporting.

### 3.4 Admin / Leadership

Admin/Leadership has appropriate organization-level governance and configuration access. Sensitive data should still follow least-privilege principles rather than assuming every administrator needs every employee datum.

### 3.5 Authorization principle

Global administrative access should remain permission/capability based. Organizational relationships add scoped manager capabilities. The implementation should avoid role explosion.

## 4. Product Pillars and Requirements

### 4.1 People

HRMS must maintain the authoritative operational employee record required for people management.

Required direction:

- employee identity and contact information;
- employee code and employment status;
- department and designation;
- joining and relevant employment dates;
- reporting relationship / manager assignment;
- system access role and permissions;
- employment history where changes matter;
- employee lifecycle status;
- appropriate personal/emergency/document information as separately approved;
- auditable HR changes.

Existing workforce and user-management capability should be retained and extended rather than rebuilt without reason.

### 4.2 Time & Attendance

HRMS must provide reliable daily attendance and historical attendance records governed by the approved Blinto Attendance Policy.

Required direction:

- clock-in and clock-out/session handling;
- policy-based classification of attendance;
- working schedules and working days;
- break configuration where applicable;
- late/absence status;
- employee attendance history;
- HR correction workflow with audit trail;
- workforce/team attendance visibility according to access scope;
- reporting/export where operationally required;
- historical attendance must preserve the policy version under which it was classified.

The existing policy/versioning engine is a foundation. Exact lateness allowances, thresholds, escalation and KPI consequences must come from the authoritative approved Attendance Policy and must not be guessed in code.

### 4.3 Leave

HRMS must operate Blinto's approved Leave Policy without requiring parallel manual balance records.

Required direction:

- configurable leave types;
- employee balances;
- balance ledger/transactions;
- leave request workflow;
- working-day and holiday calculations;
- full-day and applicable partial-day handling;
- attachments where required by policy;
- approval/rejection history;
- cancellation/adjustment behavior;
- balance reservation and restoration rules;
- employee request history;
- manager-scoped approval when the approved policy requires manager involvement;
- HR override/administration with audit trail.

Existing leave capability should be aligned to the authoritative Leave Policy rather than replaced unnecessarily.

### 4.4 Performance & Growth

This is the largest missing core product pillar and a priority after foundation/policy alignment.

HRMS must support Blinto's approved performance framework, including the L1–L7 career framework, without turning ClickUp task execution into an HRMS function.

Required direction:

- employee performance profile;
- KPI periods and results;
- monthly review records;
- Role Success Plan / role expectations;
- Growth & Development records;
- Role Excellence assessment;
- applicable competency/assessment records;
- career level L1–L7;
- level-assignment and progression history;
- review comments and evidence/references;
- employee self visibility where appropriate;
- manager review capability for scoped reports;
- HR administration and calibration capability;
- historical review records must remain traceable after later changes.

Where task-level performance evidence originates in ClickUp, HRMS should reference or receive the relevant outcome rather than becoming the task-management system.

Exact KPI formulas, weights, review rules and progression criteria must come from the approved Blinto performance documentation before implementation.

### 4.5 Communication

HRMS should remain the employee-facing source for people-related company communication.

Required direction:

- announcements/notices;
- draft/scheduled/released/archive lifecycle where appropriate;
- organization or department targeting;
- notifications;
- important dates and calendar information;
- pending employee actions surfaced clearly.

Existing API-backed announcements, notifications and calendar capability should be retained and improved based on employee experience needs.

### 4.6 People Operations / Employee Lifecycle

HRMS should progressively systematize the employee lifecycle.

Required direction:

- onboarding status and required people actions;
- probation tracking;
- confirmation decision/history;
- employment changes;
- department/designation/reporting-line changes;
- promotion and career-level changes;
- employee documents where approved;
- offboarding status and history;
- preservation of historical records after account disablement/offboarding;
- audit trail for privileged actions.

The exact workflows must be derived from approved Blinto SOPs/policies before implementation.

### 4.7 Employee Home

The dashboard should become the employee's useful daily people dashboard, not merely a collection of statistics.

It should progressively surface:

- today's attendance/status;
- leave balances and relevant requests;
- notices/announcements;
- calendar and important dates;
- performance/review status;
- pending people-related actions;
- relevant policy/SOP references;
- employee/team milestones where approved.

The current API-backed dashboard is the foundation for this experience.

### 4.8 Configuration & Governance

HRMS should provide controlled configuration for organization-wide people rules and structures.

Current/required direction includes:

- departments;
- designations;
- leave types;
- holidays;
- attendance policy;
- organization/timezone settings;
- retirement rather than destructive deletion where historical references exist;
- permission-gated writes;
- auditable privileged changes.

### 4.9 Compensation / Payroll

Payroll is **Later** and is not authorized for implementation by this PRD draft.

Existing fixture-oriented payroll screens must remain hidden from production users until compensation/payroll requirements, data sensitivity, calculations, permissions and operational ownership are explicitly defined and approved.

## 5. Cross-Cutting Requirements

### 5.1 Policy traceability

When a workflow implements an approved Blinto policy, the product requirement and implementation should be traceable to that policy. HRMS may link to the relevant SOP Library document but does not become its canonical authoring location.

### 5.2 Auditability

Privileged changes affecting employee records, attendance, leave, permissions, performance and lifecycle decisions must be attributable and historically traceable.

### 5.3 Security and privacy

- least-privilege access;
- self-service access limited to appropriate employee data;
- manager access scoped to authorized reports;
- HR/Admin access permission-based;
- sensitive data exposure minimized;
- disabled/offboarded accounts must not erase required historical records.

### 5.4 Data integrity

Operational history must not be silently rewritten when policies, organizational configuration, reporting relationships or employee attributes later change.

### 5.5 Employee usability

Routine employee actions should be understandable without HR instruction. The product should prioritize clear status, next action and useful context over administrative complexity.

### 5.6 Blinto-first scope

Requirements should solve Blinto's actual operating needs. Generic HRMS features require explicit justification rather than being added because competitors have them.

## 6. System Boundaries

### HRMS owns

People records, attendance, leave, performance/growth records, employee-facing people communication, employee lifecycle workflows and related HR configuration.

### ClickUp owns

Projects, tasks, delivery execution, assignments and day-to-day work management.

### SOP Library owns

Canonical policies, SOPs, frameworks, templates, checklists and operating documentation.

### Blinto OS

Blinto OS is the umbrella company operating system. HRMS is the people-management system within it and should integrate/reference other systems rather than absorb them.

## 7. Existing Product Classification

Based on the current repository audit, the product should be treated as follows for roadmap planning:

| Area | Current classification | Product direction |
| --- | --- | --- |
| Authentication / RBAC | Strong foundation | Retain; extend scoped manager capability |
| Workforce / Users | Production foundation, incomplete domain depth | Extend employee/reporting/lifecycle model |
| Attendance | Production foundation | Align exact rules to approved policy |
| Leave | Production foundation | Align workflow/approval rules to approved policy |
| Dashboard | API-backed foundation | Evolve into richer Employee Home |
| Calendar | API-backed foundation | Retain and integrate with employee experience |
| Announcements | API-backed foundation | Retain and improve targeting/actions as needed |
| Notifications | API-backed foundation | Extend for future people workflows |
| Configuration | Strong foundation | Retain; govern via permissions and policy |
| Audit | Strong foundation | Extend coverage with new privileged workflows |
| Performance & Growth | Missing as a complete product pillar | Build after requirements/policy definition |
| Employee Lifecycle | Partial | Build progressively from approved SOPs |
| Payroll | Fixture/incomplete; intentionally hidden | Park until separately approved |

This classification should be revalidated during implementation planning when repository behavior changes.

## 8. Now / Next / Later Roadmap

### NOW — Stabilize + Policy Alignment

1. Preserve and stabilize current production HRMS capability.
2. Add the organizational reporting relationship required for manager/team-lead capabilities.
3. Define scoped manager authorization without adding a global Manager RBAC role.
4. Align Attendance with the authoritative Blinto Attendance Policy.
5. Align Leave with the authoritative Blinto Leave Policy.
6. Complete the employee/organization model required by the current people operation.
7. Remove or isolate stale fixture/demo behavior from production-facing flows.
8. Verify audit coverage for privileged changes.

### NEXT — Performance & Growth

1. Translate the approved Blinto Performance Framework into detailed product rules.
2. Implement KPI periods/results and Monthly Reviews.
3. Implement Role Success Plan / role expectations.
4. Implement Growth & Development and Role Excellence records.
5. Implement L1–L7 career level and progression history.
6. Implement employee, manager and HR review experiences with correct scope.
7. Reference relevant ClickUp performance evidence without duplicating task management.

### NEXT — Employee Lifecycle

1. Onboarding.
2. Probation and confirmation.
3. Employment and reporting-line changes.
4. Employee documents where approved.
5. Promotion/career changes.
6. Offboarding and historical preservation.

### THEN — Employee Experience

1. Richer Employee Home.
2. Consolidated pending actions.
3. Relevant policy/SOP references.
4. Important employee/team milestones.
5. Stronger workflow notifications and reminders.

### LATER — Compensation / Payroll

Define payroll/compensation as a separate Product decision before exposing or implementing production payroll functionality.

## 9. Product Decisions Already Approved

- HRMS is an internal Blinto product within Blinto OS.
- HRMS is not a replacement for ClickUp.
- SOP Library remains the canonical policy/SOP source.
- Existing HRMS is team-built production work and should be improved, not unnecessarily rebuilt.
- BAF documentation governs future product development.
- Manager / Team Lead is an organizational relationship with scoped capability, **not a fourth global RBAC role**.
- Payroll remains outside the active core roadmap until separately approved.

## 10. Requirements That Must Not Be Guessed

Before implementation, retrieve the authoritative Blinto source for any rule involving:

- attendance timing, lateness allowances, escalation or KPI impact;
- leave eligibility, balances, probation rules, approval chain, attachments or emergency handling;
- KPI formulas, weights, ratings and review cadence;
- L1–L7 assignment/progression criteria;
- probation/confirmation rules;
- onboarding/offboarding requirements;
- sensitive employee documents/data;
- payroll or compensation calculations.

If an authoritative rule is missing or contradictory, Product must stop and obtain Product Owner clarification rather than letting Engineering invent the rule.

## 11. Definition of Product Readiness

A module is not considered complete merely because a screen exists. A production-ready HRMS capability should have:

- approved requirement/business rule;
- defined access and data scope;
- real persisted data and API behavior;
- usable employee/HR/manager experience as applicable;
- validation and edge-case handling;
- audit behavior where decisions matter;
- automated testing appropriate to risk;
- no fixture/invented production data;
- operational ownership and policy traceability where applicable.

## 12. Approval Gate

This PRD defines the product requirements and roadmap. It does not by itself authorize implementation of every listed module.

After Product Owner approval:

1. Product requirements in this document become the baseline for the next BAF phases.
2. Experience proceeds to `docs/03-ui-ux.md` for approved Now-scope workflows.
3. Engineering implementation should be derived from approved Product and Experience documentation.
4. Individual implementation work may then be built directly or assigned to the team through scoped engineering tasks.

Any material change to product scope or business rules should return to the appropriate Product documentation/approval step before implementation.