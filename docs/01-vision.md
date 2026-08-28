# Blinto HRMS — Product Vision

**Status:** Draft for Product Owner approval  
**Framework:** Blinto AI Framework (BAF)  
**Product:** Blinto HRMS  
**URL:** https://hrms.blinto.co/  
**Repository:** `teamblinto/blinto-hrms`

## 1. Vision

Blinto HRMS is Blinto's internal people-management platform: the single employee-facing place for managing and understanding the people side of work at Blinto.

It gives team members a clear home for their employment information, attendance, leave, company notices, calendar, performance and people-related actions, while giving HR and leadership the controls, records and visibility required to manage the team consistently.

Blinto HRMS is a system within **Blinto OS**. It is not intended to replace every operational system used by the company.

## 2. Problem

People operations become fragmented when employee records, attendance, leave, performance, notices, policies and approvals are spread across spreadsheets, chat, task-management tools and individual knowledge.

This creates avoidable problems:

- employees do not have one reliable place to understand their people-related information;
- HR must manually coordinate routine operations and maintain records across tools;
- managers lack consistent visibility into attendance, leave and performance;
- company policies can become disconnected from the software workflows that are supposed to enforce them;
- performance history and career development are difficult to maintain consistently over time;
- operational knowledge can become dependent on individuals instead of systems.

## 3. Product Goal

Create a focused, reliable internal HRMS that becomes the **people-management system of record and employee dashboard for Blinto**.

The product should make routine people operations self-service where appropriate, policy-driven where rules exist, auditable where decisions matter, and simple enough that employees actually use it.

## 4. Primary Users

### Employee

Needs a simple place to see and manage their own people-related information: attendance, leave, calendar, notices, profile, performance and required actions.

### Manager / Team Lead

Needs visibility into the people they are responsible for, relevant requests and performance information without receiving unrestricted HR access.

### HR / People Operations

Needs operational control over employee records, attendance, leave, policies as implemented in workflows, employee lifecycle processes, notices and reporting.

### Admin / Leadership

Needs appropriate company-level visibility, configuration, governance and decision support while respecting access boundaries for sensitive employee data.

## 5. Product Pillars

### People

Employee directory and profiles, organizational information, roles, departments, reporting relationships and employment lifecycle records.

### Time & Availability

Attendance, working schedules, late/absence handling, corrections, leave, leave balances, holidays and calendar.

### Performance & Growth

KPI records, monthly reviews, role expectations, growth and development, career levels, review history and progression.

### Communication

Company notices, announcements, notifications, important dates and employee actions requiring attention.

### People Operations

Onboarding, probation/confirmation, employment changes, documents, approvals, offboarding and HR administration.

### Employee Home

A useful daily dashboard that surfaces the employee's current status, attendance, leave, notices, calendar, performance and pending actions.

## 6. System Boundaries

Blinto HRMS must remain focused on **people, time, performance and employee operations**.

It should integrate with or reference other Blinto systems rather than absorbing their responsibilities.

### Blinto OS

Blinto OS is the umbrella operating system for the company. HRMS is one system within Blinto OS.

### SOP Library

The SOP Library owns Blinto's approved SOPs, policies, frameworks, templates, checklists and execution knowledge.

HRMS may surface or link to relevant policies and SOPs and must implement approved business rules where applicable, but HRMS is **not the canonical authoring repository for the SOP Library**.

Principle: **Policies define the rules; HRMS implements the applicable rules.**

### ClickUp

ClickUp remains the system for project/task execution, assignments and delivery workflows.

HRMS should not become a general task-management product. Where useful, HRMS can receive outcomes or references from ClickUp, particularly for performance processes.

### Project Documentation / Blinto AI Framework

Project-specific product and engineering documentation belongs with the relevant project's repository under the Blinto AI Framework. HRMS itself follows this framework through its `/docs` product documentation.

## 7. Product Principles

1. **Documentation before implementation.** Approved product requirements govern development.
2. **Policy-driven, not hard-coded assumptions.** HR rules should reflect approved Blinto policies and configurable business rules where appropriate.
3. **One source of truth per concern.** Avoid duplicating ownership across HRMS, SOP Library and ClickUp.
4. **Employee-first usability.** Routine actions should be obvious and require minimal HR intervention.
5. **Role-appropriate access.** Sensitive people data must be exposed only to users who need it.
6. **Audit important decisions.** Changes to attendance, leave, employee records, permissions and performance records should be traceable.
7. **Build for Blinto first.** Solve Blinto's real operating requirements before adding generic HRMS features.
8. **System over individual dependency.** Core people operations should continue consistently regardless of which individual is executing them.
9. **Do not duplicate task management.** Work execution remains in ClickUp.
10. **Keep the product focused.** Features outside the people-management domain require an explicit product decision before inclusion.

## 8. Success Definition

Blinto HRMS is successful when:

- employees use it as their primary dashboard for people-related information and actions;
- attendance and leave can be operated according to approved Blinto policies without parallel manual records;
- HR has a reliable employee system of record;
- managers can complete relevant people approvals and reviews within clear permission boundaries;
- Blinto's performance framework can be recorded and reviewed consistently over time;
- important employee and HR actions are auditable;
- relevant policies remain connected to the workflows that implement them;
- routine HR administration requires less manual coordination and fewer disconnected spreadsheets/messages.

## 9. Current Product Reality

The existing application already contains meaningful foundations, including authentication/RBAC, workforce/user management, attendance, leave, calendar, announcements, notifications, dashboard, settings and audit-related backend capabilities, with corresponding frontend areas for several of these modules.

However, the existing implementation predates this approved BAF product definition. The next PRD must therefore classify existing capabilities as **production-ready, partial, UI-only, needs redesign, missing or not needed** rather than assuming that an existing screen equals a completed product feature.

Payroll currently exists as incomplete/fixture-oriented product work and is not considered a core roadmap commitment until explicitly approved in the PRD.

## 10. Initial Roadmap Direction

The PRD should evaluate and prioritize the following sequence without treating it as final approval:

- **Foundation:** complete and stabilize existing core HRMS capabilities and real data/API integration.
- **Attendance & Leave:** align workflows and rules with approved Blinto policies.
- **Performance & Growth:** implement Blinto's KPI, review and career-development framework.
- **Employee Lifecycle:** onboarding, probation/confirmation, employment changes, documents and offboarding.
- **Employee Home:** consolidate notices, calendar, balances, status, performance and pending actions into a useful daily experience.
- **Compensation/Payroll:** evaluate separately after the core people platform is stable.

## 11. Explicit Non-Goals for the Current Product Vision

Unless separately approved, Blinto HRMS will not become:

- a replacement for ClickUp project/task management;
- the canonical SOP/policy authoring system;
- a CRM or sales system;
- a project profitability or general accounting platform;
- a generic all-in-one ERP;
- an external commercial HRMS product for other companies.

## 12. Approval Gate

This document defines the product direction only. It does **not** authorize implementation of new modules.

After Product Owner approval, the Product phase proceeds to `docs/02-prd.md`, where the existing product will be audited feature-by-feature and the authoritative **Now / Next / Later** roadmap, requirements, personas, permissions and business rules will be defined.
