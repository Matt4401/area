// Tables of the engine module go here; no other module imports this file (ADR-0006).

// ADR-0008: the engine publishes reaction jobs through its outbox and processes
// detected events and job results once, through its inbox.
export { outbox, processedMessages } from '@area/messaging/tables';
