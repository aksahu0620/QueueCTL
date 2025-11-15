const Worker = require('./worker');
const JobStorage = require('./storage');
const path = require('path');
const fs = require('fs');

class WorkerManager {
  constructor() {
    this.workers = new Map();
    this.storage = new JobStorage();
    this.pidFile = path.join(process.cwd(), '.queuectl', 'workers.pid');
  }

  startWorkers(count = 1) {
    const existingCount = this.workers.size;
    const toStart = Math.max(0, count - existingCount);

    for (let i = 0; i < toStart; i++) {
      const workerId = `worker-${Date.now()}-${i}`;
      const worker = new Worker(workerId, this.storage);
      worker.start();
      this.workers.set(workerId, worker);
    }

    this.savePids();
    return this.workers.size;
  }

  stopWorkers() {
    const stopPromises = Array.from(this.workers.values()).map(worker => worker.stop());
    return Promise.all(stopPromises).then(() => {
      this.workers.clear();
      this.deletePids();
    });
  }

  getWorkerCount() {
    return this.workers.size;
  }

  getActiveWorkers() {
    return Array.from(this.workers.entries()).map(([id, worker]) => ({
      id,
      running: worker.isRunning(),
      currentJob: worker.getCurrentJob()?.id || null
    }));
  }

  savePids() {
    const pids = Array.from(this.workers.keys());
    const dataDir = path.join(process.cwd(), '.queuectl');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(this.pidFile, JSON.stringify(pids, null, 2));
  }

  deletePids() {
    if (fs.existsSync(this.pidFile)) {
      fs.unlinkSync(this.pidFile);
    }
  }

  loadWorkers() {
    if (fs.existsSync(this.pidFile)) {
      try {
        const pids = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
        pids.forEach(pid => {
          if (!this.workers.has(pid)) {
            const worker = new Worker(pid, this.storage);
            worker.start();
            this.workers.set(pid, worker);
          }
        });
      } catch (error) {
        console.error('Error loading workers:', error.message);
      }
    }
  }
}

module.exports = WorkerManager;




