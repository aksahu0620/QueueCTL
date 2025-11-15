#!/usr/bin/env node

const { Command } = require('commander');
const JobStorage = require('./storage');
const WorkerManager = require('./worker-manager');

const program = new Command();

program
  .name('queuectl')
  .description('CLI-based background job queue system')
  .version('1.0.0');

const storage = new JobStorage();
const workerManager = new WorkerManager();

program
  .command('enqueue')
  .description('Add a new job to the queue')
  .argument('<job-data>', 'Job data as JSON string')
  .action(async (jobDataStr) => {
    try {
      const jobData = JSON.parse(jobDataStr);
      
      if (!jobData.id || !jobData.command) {
        console.error('Error: Job must have "id" and "command" fields');
        process.exit(1);
      }

      const existing = await storage.getJob(jobData.id);
      if (existing) {
        console.error(`Error: Job with id "${jobData.id}" already exists`);
        process.exit(1);
      }

      await storage.createJob({
        id: jobData.id,
        command: jobData.command,
        state: 'pending',
        attempts: 0,
        max_retries: jobData.max_retries || 3
      });

      console.log(`Job "${jobData.id}" enqueued successfully`);
    } catch (error) {
      console.error('Error:', error.message);
      process.exit(1);
    }
  });

const workerCmd = program
  .command('worker')
  .description('Manage worker processes');

workerCmd
  .command('start')
  .description('Start worker processes')
  .option('-c, --count <number>', 'Number of workers to start', '1')
  .action((options) => {
    const count = parseInt(options.count, 10);
    if (isNaN(count) || count < 1) {
      console.error('Error: Count must be a positive integer');
      process.exit(1);
    }

    const started = workerManager.startWorkers(count);
    console.log(`Started ${started} worker(s). Press Ctrl+C to stop.`);
    
    const shutdown = async () => {
      console.log('\nShutting down workers...');
      await workerManager.stopWorkers();
      storage.close();
      process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    
    process.stdin.resume();
  });

workerCmd
  .command('stop')
  .description('Stop all running workers gracefully')
  .action(async () => {
    await workerManager.stopWorkers();
    console.log('All workers stopped');
    storage.close();
    process.exit(0);
  });

program
  .command('status')
  .description('Show summary of all job states and active workers')
  .action(async () => {
    const stats = await storage.getStats();
    const workers = workerManager.getActiveWorkers();
    
    console.log('\n=== Job Statistics ===');
    const statsMap = {};
    stats.forEach(stat => {
      statsMap[stat.state] = stat.count;
    });
    
    const states = ['pending', 'processing', 'completed', 'failed', 'dead'];
    states.forEach(state => {
      const count = statsMap[state] || 0;
      console.log(`${state.padEnd(12)}: ${count}`);
    });
    
    console.log('\n=== Active Workers ===');
    if (workers.length === 0) {
      console.log('No active workers');
    } else {
      workers.forEach(worker => {
        const jobInfo = worker.currentJob ? ` (processing: ${worker.currentJob})` : ' (idle)';
        console.log(`${worker.id}${jobInfo}`);
      });
    }
    console.log();
  });

program
  .command('list')
  .description('List jobs by state')
  .option('-s, --state <state>', 'Filter by state (pending, processing, completed, failed, dead)')
  .action(async (options) => {
    const jobs = await storage.listJobs(options.state || null);
    
    if (jobs.length === 0) {
      console.log('No jobs found');
      return;
    }

    console.log('\n=== Jobs ===');
    jobs.forEach(job => {
      const retryInfo = job.next_retry_at ? ` (retry at: ${job.next_retry_at})` : '';
      const lockedInfo = job.locked_by ? ` [locked by: ${job.locked_by}]` : '';
      console.log(`ID: ${job.id}`);
      console.log(`  Command: ${job.command}`);
      console.log(`  State: ${job.state} (attempts: ${job.attempts}/${job.max_retries})${retryInfo}${lockedInfo}`);
      console.log(`  Created: ${job.created_at}`);
      if (job.error) {
        console.log(`  Error: ${job.error}`);
      }
      console.log();
    });
  });

const dlqCmd = program
  .command('dlq')
  .description('Dead Letter Queue operations');

dlqCmd
  .command('list')
  .description('List all jobs in the Dead Letter Queue')
  .action(async () => {
    const dlqJobs = await storage.getDLQJobs();
    
    if (dlqJobs.length === 0) {
      console.log('No jobs in Dead Letter Queue');
      return;
    }

    console.log('\n=== Dead Letter Queue ===');
    dlqJobs.forEach(job => {
      console.log(`ID: ${job.id}`);
      console.log(`  Command: ${job.command}`);
      console.log(`  Attempts: ${job.attempts}/${job.max_retries}`);
      console.log(`  Failed at: ${job.updated_at}`);
      if (job.error) {
        console.log(`  Last Error: ${job.error}`);
      }
      console.log();
    });
  });

dlqCmd
  .command('retry')
  .description('Retry a job from the Dead Letter Queue')
  .argument('<job-id>', 'Job ID to retry')
  .action(async (jobId) => {
    const job = await storage.retryDLQJob(jobId);
    
    if (!job) {
      console.error(`Error: Job "${jobId}" not found in Dead Letter Queue`);
      process.exit(1);
    }

    console.log(`Job "${jobId}" moved back to pending queue`);
  });

const configCmd = program
  .command('config')
  .description('Manage configuration');

configCmd
  .command('set')
  .description('Set a configuration value')
  .argument('<key>', 'Configuration key')
  .argument('<value>', 'Configuration value')
  .action(async (key, value) => {
    await storage.setConfig(key, value);
    console.log(`Configuration "${key}" set to "${value}"`);
  });

configCmd
  .command('get')
  .description('Get a configuration value')
  .argument('<key>', 'Configuration key')
  .action(async (key) => {
    const value = await storage.getConfig(key);
    if (value === null) {
      console.log(`Configuration "${key}" not found`);
    } else {
      console.log(`${key} = ${value}`);
    }
  });

configCmd
  .command('list')
  .description('List all configuration values')
  .action(async () => {
    const configs = await storage.getAllConfig();
    
    if (configs.length === 0) {
      console.log('No configuration values set');
      return;
    }

    console.log('\n=== Configuration ===');
    configs.forEach(config => {
      console.log(`${config.key} = ${config.value}`);
    });
    console.log();
  });

if (require.main === module) {
  program.parse();
}

module.exports = program;
