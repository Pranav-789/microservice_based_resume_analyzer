# Future Tasks

## 1. Create a Separate Mailing Service
- [ ] Extract email sending logic from `src/utils/mailservice.ts` into a dedicated mailing service (e.g., `mailService`).
- [ ] Decouple `authenticationService` (such as `signup` and password reset flows) from synchronous SMTP calls by publishing email jobs to a queue (e.g., BullMQ / Redis or message broker) or calling the mailing service asynchronously so auth endpoints respond without waiting on SMTP round-trips.
- [ ] Move SMTP configuration (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) and templates (verification email, password reset email) to the new mailing service.
- [ ] Add retry/backoff and failure logging for failed email deliveries.
