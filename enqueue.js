const JobStorage = require('./src/storage');

const jobId = process.argv[2];
const command = process.argv[3];
const maxRetries = parseInt(process.argv[4]) || 3;

if (!jobId || !command) {
  console.error('Usage: node enqueue.js <job-id> <command> [max-retries]');
  console.error('Example: node enqueue.js job1 "echo hello" 3');
  process.exit(1);
}

const storage = new JobStorage();

try {
  storage.createJob({
    id: jobId,
    command: command,
    state: 'pending',
    attempts: 0,
    max_retries: maxRetries
  });
  console.log(`Job "${jobId}" enqueued successfully`);
  storage.close();
} catch (error) {
  console.error('Error:', error.message);
  storage.close();
  process.exit(1);
}

