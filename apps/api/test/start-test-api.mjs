process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/nusa_erp_test?schema=public';
process.env.PORT = '4100';
process.env.NODE_ENV = 'test';
await import('../dist/main.js');

