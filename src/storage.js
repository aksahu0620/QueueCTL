const fs = require('fs');
const path = require('path');

class JobStorage {
  constructor(dbPath = null) {
    if (!dbPath) {
      this.dataDir = path.join(process.cwd(), '.queuectl');
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      this.jobsFile = path.join(this.dataDir, 'jobs.json');
      this.configFile = path.join(this.dataDir, 'config.json');
    } else {
      this.dataDir = path.dirname(dbPath);
      this.jobsFile = dbPath;
      this.configFile = path.join(this.dataDir, 'config.json');
    }
    
    this.lockFile = path.join(this.dataDir, '.lock');
    this.initStorage();
  }

  initStorage() {
    if (!fs.existsSync(this.jobsFile)) {
      this.writeJobsSync({});
    }
    if (!fs.existsSync(this.configFile)) {
      this.writeConfigSync({});
    }
  }

  acquireLock(timeout = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (!fs.existsSync(this.lockFile)) {
          fs.writeFileSync(this.lockFile, process.pid.toString());
          return true;
        }
        const lockPid = parseInt(fs.readFileSync(this.lockFile, 'utf8'));
        if (lockPid && !this.isProcessRunning(lockPid)) {
          fs.unlinkSync(this.lockFile);
          continue;
        }
      } catch (error) {
      }
      const now = Date.now();
      while (Date.now() - now < 100) {}
    }
    return false;
  }

  releaseLock() {
    try {
      if (fs.existsSync(this.lockFile)) {
        fs.unlinkSync(this.lockFile);
      }
    } catch (error) {
    }
  }

  isProcessRunning(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  readJobsSync() {
    try {
      const data = fs.readFileSync(this.jobsFile, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      return {};
    }
  }

  writeJobsSync(jobs) {
    fs.writeFileSync(this.jobsFile, JSON.stringify(jobs, null, 2));
  }

  readConfigSync() {
    try {
      const data = fs.readFileSync(this.configFile, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      return {};
    }
  }

  writeConfigSync(config) {
    fs.writeFileSync(this.configFile, JSON.stringify(config, null, 2));
  }

  createJob(jobData) {
    const jobs = this.readJobsSync();
    
    if (jobs[jobData.id]) {
      throw new Error(`Job with id "${jobData.id}" already exists`);
    }

    const now = new Date().toISOString();
    jobs[jobData.id] = {
      id: jobData.id,
      command: jobData.command,
      state: jobData.state || 'pending',
      attempts: jobData.attempts || 0,
      max_retries: jobData.max_retries || 3,
      created_at: now,
      updated_at: now,
      next_retry_at: null,
      locked_by: null,
      locked_at: null,
      output: null,
      error: null
    };

    this.writeJobsSync(jobs);
  }

  getJob(id) {
    const jobs = this.readJobsSync();
    return jobs[id] || null;
  }

  listJobs(state = null) {
    const jobs = this.readJobsSync();
    const jobList = Object.values(jobs);
    
    if (state) {
      return jobList.filter(job => job.state === state).sort((a, b) => 
        new Date(a.created_at) - new Date(b.created_at)
      );
    }
    
    return jobList.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  acquireJob(workerId, lockTimeout = 30000) {
    const jobs = this.readJobsSync();
    const now = new Date().toISOString();
    const lockExpiry = new Date(Date.now() - lockTimeout).toISOString();
    
    let jobToLock = null;
    
    for (const [id, job] of Object.entries(jobs)) {
      if (job.state === 'pending' &&
          (!job.next_retry_at || job.next_retry_at <= now) &&
          (!job.locked_by || !job.locked_at || job.locked_at < lockExpiry)) {
        jobToLock = job;
        break;
      }
    }
    
    if (!jobToLock) {
      return null;
    }
    
    jobs[jobToLock.id] = {
      ...jobToLock,
      state: 'processing',
      locked_by: workerId,
      locked_at: now,
      updated_at: now
    };
    
    this.writeJobsSync(jobs);
    return jobs[jobToLock.id];
  }

  updateJobState(id, state, output = null, error = null) {
    const jobs = this.readJobsSync();
    if (!jobs[id]) return;
    
    jobs[id] = {
      ...jobs[id],
      state,
      updated_at: new Date().toISOString(),
      output,
      error,
      locked_by: null,
      locked_at: null
    };
    
    this.writeJobsSync(jobs);
  }

  incrementAttempts(id) {
    const jobs = this.readJobsSync();
    const job = jobs[id];
    
    if (!job) return null;
    
    const newAttempts = job.attempts + 1;
    let nextRetryAt = null;
    let newState = 'failed';
    
    if (newAttempts < job.max_retries) {
      const config = this.readConfigSync();
      const backoffBase = parseFloat(config.backoff_base) || 2;
      const delaySeconds = Math.pow(backoffBase, newAttempts);
      nextRetryAt = new Date(Date.now() + delaySeconds * 1000).toISOString();
      newState = 'pending';
    } else {
      newState = 'dead';
    }
    
    jobs[id] = {
      ...job,
      attempts: newAttempts,
      state: newState,
      next_retry_at: nextRetryAt,
      updated_at: new Date().toISOString(),
      locked_by: null,
      locked_at: null
    };
    
    this.writeJobsSync(jobs);
    return jobs[id];
  }

  getStats() {
    const jobs = this.readJobsSync();
    const stats = {};
    
    Object.values(jobs).forEach(job => {
      stats[job.state] = (stats[job.state] || 0) + 1;
    });
    
    return Object.entries(stats).map(([state, count]) => ({ state, count }));
  }

  getDLQJobs() {
    return this.listJobs('dead');
  }

  retryDLQJob(id) {
    const jobs = this.readJobsSync();
    const job = jobs[id];
    
    if (!job || job.state !== 'dead') {
      return null;
    }
    
    jobs[id] = {
      ...job,
      state: 'pending',
      attempts: 0,
      next_retry_at: null,
      updated_at: new Date().toISOString(),
      error: null
    };
    
    this.writeJobsSync(jobs);
    return jobs[id];
  }

  setConfig(key, value) {
    const config = this.readConfigSync();
    config[key] = String(value);
    this.writeConfigSync(config);
  }

  getConfig(key) {
    const config = this.readConfigSync();
    return config[key] || null;
  }

  getAllConfig() {
    const config = this.readConfigSync();
    return Object.entries(config).map(([key, value]) => ({ key, value }));
  }

  close() {
    this.releaseLock();
  }
}

module.exports = JobStorage;
