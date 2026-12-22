// Test processes never touch live providers: env.providerMode is forced to "mock" when NODE_ENV=test,
// and real provider keys are blanked here as a second guard.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://anupam@localhost:5432/voilamark_next_test';
process.env.OPENAI_API_KEY = '';
process.env.SERPER_API_KEY = '';
process.env.LINKEDIN_CLIENT_ID = 'test-client';
process.env.LINKEDIN_CLIENT_SECRET = 'test-secret';
process.env.SYSTEM_SMTP_URL = '';
process.env.VOILA_AUTH_SECRET ||= 'test-auth-secret-0123456789abcdef0123456789abcdef';
process.env.VOILA_SECURITY_ENCRYPTION_KEY ||= '0'.repeat(63) + '1';
process.env.VM_HASH_SECRET ||= 'test-hash-secret-0123456789abcdef0123456789abcdef';
