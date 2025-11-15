const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

class Worker {
  constructor(workerId, storage) {
    this.workerId = workerId;
    this.storage = storage;
    this.running = false;
    this.currentJob = null;
    this.pollInterval = 1000;
    this.timeout = null;
  }

  async executeCommand(command) {
    try {
      const { stdout, stderr } = await execAsync(command, {
        timeout: 300000,
        maxBuffer: 10 * 1024 * 1024
      });
      return { success: true, output: stdout || stderr || '', error: null };
    } catch (error) {
      return {
        success: false,
        output: error.stdout || '',
        error: error.stderr || error.message
      };
    }
  }

  async processJob() {
    if (!this.running) return;

    try {
      const job = this.storage.acquireJob(this.workerId);
      
      if (!job) {
        this.timeout = setTimeout(() => this.processJob(), this.pollInterval);
        return;
      }

      this.currentJob = job;
      const result = await this.executeCommand(job.command);

      if (result.success) {
        this.storage.updateJobState(job.id, 'completed', result.output, null);
      } else {
        const updatedJob = this.storage.incrementAttempts(job.id);
        if (updatedJob && updatedJob.state === 'failed') {
          this.storage.updateJobState(job.id, 'failed', result.output, result.error);
        } else if (updatedJob && updatedJob.state === 'dead') {
          this.storage.updateJobState(job.id, 'dead', result.output, result.error);
        }
      }

      this.currentJob = null;
      this.timeout = setTimeout(() => this.processJob(), 100);
    } catch (error) {
      if (this.currentJob) {
        const updatedJob = this.storage.incrementAttempts(this.currentJob.id);
        this.storage.updateJobState(
          this.currentJob.id,
          updatedJob?.state || 'failed',
          null,
          error.message
        );
        this.currentJob = null;
      }
      this.timeout = setTimeout(() => this.processJob(), this.pollInterval);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.processJob();
  }

  async stop() {
    this.running = false;
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }

    if (this.currentJob) {
      await new Promise((resolve) => {
        const checkInterval = setInterval(() => {
          if (!this.currentJob) {
            clearInterval(checkInterval);
            resolve();
          }
        }, 100);
        
        setTimeout(() => {
          clearInterval(checkInterval);
          resolve();
        }, 30000);
      });
    }
  }

  isRunning() {
    return this.running;
  }

  getCurrentJob() {
    return this.currentJob;
  }
}

module.exports = Worker;

