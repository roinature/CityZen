// Runs the same keyboard, touch, entry, seated-driver and exit checks as the Civic.
process.env.QA_MODEL = 'cheetah';
await import('./check-civic-doors.mjs');
