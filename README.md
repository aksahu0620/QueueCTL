# QueueCTL - Background Job Queue System

A production-grade CLI-based background job queue system built with Node.js, featuring worker processes, automatic retries with exponential backoff, and a Dead Letter Queue (DLQ) for permanently failed jobs.

> **Note**: A working CLI demo video is available: [Watch Demo Video](https://drive.google.com/file/d/1mLbdPqVSUAUnEs4NnoMtlzIVf2lNwkb3/view?usp=sharing)

## 🚀 Features

- ✅ **Job Management**: Enqueue, list, and track jobs through their lifecycle
- ✅ **Worker Processes**: Run multiple workers in parallel to process jobs concurrently
- ✅ **Automatic Retries**: Failed jobs automatically retry with exponential backoff
- ✅ **Dead Letter Queue**: Permanently failed jobs are moved to DLQ for manual inspection
- ✅ **Persistent Storage**: JSON-based file storage ensures jobs survive restarts
- ✅ **Concurrency Control**: Prevents duplicate job processing with locking mechanism
- ✅ **Graceful Shutdown**: Workers finish current jobs before stopping
- ✅ **Configuration Management**: Customize retry counts and backoff behavior

## 📋 Prerequisites

- Node.js >= 14.0.0
- npm or yarn

## 🛠️ Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd queuectl
```

2. Install dependencies:
```bash
npm install
```

3. Make the CLI executable (Unix/Linux/Mac):
```bash
chmod +x src/cli.js
```

## 📖 Usage

### Windows Users Note

On Windows PowerShell, JSON escaping can be tricky. Use the helper script for easier job enqueueing:

```powershell
# Using helper script (recommended for Windows)
node enqueue.js <job-id> "<command>" [max-retries]

# Examples:
node enqueue.js job1 "echo Hello World"
node enqueue.js job2 "dir" 5
```

Alternatively, use the CLI directly with proper JSON escaping (see examples below).

### Basic Commands

#### Enqueue a Job

Add a new job to the queue:

```bash
node src/cli.js enqueue '{"id":"job1","command":"echo Hello World"}'
```

With custom retry count:
```bash
node src/cli.js enqueue '{"id":"job2","command":"sleep 2","max_retries":5}'
```

#### Start Workers

Start a single worker:
```bash
node src/cli.js worker start
```

Start multiple workers:
```bash
node src/cli.js worker start --count 3
```

Workers will continue running until you press `Ctrl+C` (graceful shutdown).

#### Stop Workers

Stop all running workers:
```bash
node src/cli.js worker stop
```

#### Check Status

View job statistics and active workers:
```bash
node src/cli.js status
```

Example output:
```
=== Job Statistics ===
pending      : 2
processing   : 1
completed    : 5
failed       : 0
dead         : 1

=== Active Workers ===
worker-1234567890-0 (processing: job3)
worker-1234567890-1 (idle)
```

#### List Jobs

List all jobs:
```bash
node src/cli.js list
```

Filter by state:
```bash
node src/cli.js list --state pending
node src/cli.js list --state completed
node src/cli.js list --state dead
```

#### Dead Letter Queue

List all jobs in DLQ:
```bash
node src/cli.js dlq list
```

Retry a job from DLQ:
```bash
node src/cli.js dlq retry job1
```

#### Configuration

Set configuration values:
```bash
node src/cli.js config set max-retries 5
node src/cli.js config set backoff_base 3
```

Get a configuration value:
```bash
node src/cli.js config get max-retries
```

List all configuration:
```bash
node src/cli.js config list
```

## 🏗️ Architecture Overview

### Job Lifecycle

Jobs progress through the following states:

1. **pending**: Job is waiting to be picked up by a worker
2. **processing**: Job is currently being executed by a worker
3. **completed**: Job executed successfully
4. **failed**: Job failed but is retryable (will retry with backoff)
5. **dead**: Job permanently failed (moved to DLQ after max retries)

### Data Persistence

- Uses JSON file storage in `.queuectl/jobs.json` and `.queuectl/config.json`
- All job data, state, and configuration persists across restarts
- Storage files are automatically initialized on first run
- File-based locking prevents concurrent access issues

### Worker System

- Workers poll the storage for pending jobs
- Each worker can process one job at a time
- Jobs are locked during processing to prevent duplicate execution
- Lock timeout prevents stuck jobs (default: 30 seconds)
- Workers gracefully shutdown, finishing current jobs before exiting

### Retry Mechanism

- Failed jobs automatically retry with exponential backoff
- Backoff formula: `delay = base ^ attempts` seconds
- Default backoff base: 2 (configurable via `backoff_base`)
- Example delays: 2s, 4s, 8s, 16s for attempts 1, 2, 3, 4

### Concurrency Control

- File-based locking prevents multiple workers from processing the same job
- Lock includes worker ID and timestamp in job metadata
- Stale locks (older than 30 seconds) are automatically released

## 🧪 Testing

Run the validation script to test core functionality:

```bash
npm test
```

Or manually:

```bash
node test/validate.js
```

The test script validates:
- Job enqueueing
- Successful job execution
- Failed job retries
- DLQ functionality
- Multiple workers processing jobs
- Job persistence across restarts

### Manual Testing Scenarios

1. **Basic Job Completion**:
```bash
node src/cli.js enqueue '{"id":"test1","command":"echo success"}'
node src/cli.js worker start --count 1
# Wait a moment, then check status
node src/cli.js status
```

2. **Failed Job with Retries**:
```bash
node src/cli.js enqueue '{"id":"test2","command":"exit 1","max_retries":3}'
node src/cli.js worker start --count 1
# Check status after retries complete
node src/cli.js list --state dead
```

3. **Multiple Workers**:
```bash
node src/cli.js enqueue '{"id":"job1","command":"sleep 1"}'
node src/cli.js enqueue '{"id":"job2","command":"sleep 1"}'
node src/cli.js enqueue '{"id":"job3","command":"sleep 1"}'
node src/cli.js worker start --count 3
# Observe parallel processing
```

4. **DLQ Retry**:
```bash
node src/cli.js dlq list
node src/cli.js dlq retry <job-id>
node src/cli.js status
```

## 📁 Project Structure

```
queuectl/
├── src/
│   ├── cli.js              # CLI interface and command handlers
│   ├── storage.js          # JSON file storage layer
│   ├── worker.js           # Worker process implementation
│   └── worker-manager.js   # Worker lifecycle management
├── test/
│   └── validate.js         # Test/validation script
├── enqueue.js              # Helper script for easy job enqueueing (Windows-friendly)
├── .queuectl/              # Runtime data (created automatically)
│   ├── jobs.json           # Job storage file
│   ├── config.json         # Configuration file
│   └── workers.pid         # Worker tracking file
├── package.json
└── README.md
```

## ⚙️ Configuration

### Available Configuration Keys

- `max-retries`: Default maximum retry attempts (default: 3)
- `backoff_base`: Base for exponential backoff calculation (default: 2)

### Setting Configuration

Configuration is stored in `.queuectl/config.json` and persists across restarts:

```bash
node src/cli.js config set backoff_base 3
node src/cli.js config set max-retries 5
```

## 🔍 Assumptions & Trade-offs

### Assumptions

1. **Command Execution**: Jobs execute shell commands using Node.js `child_process.exec`
2. **Exit Codes**: Commands returning non-zero exit codes are considered failures
3. **Timeout**: Job execution timeout is set to 5 minutes (300 seconds)
4. **Lock Timeout**: Stale locks expire after 30 seconds
5. **Polling Interval**: Workers poll for new jobs every 1 second when idle

### Trade-offs

1. **JSON over SQLite**: Chose JSON file storage for simplicity and no external dependencies. File-based locking ensures safe concurrent access
2. **In-process Workers**: Workers run in the same process for simplicity; could be extended to separate processes
3. **Polling vs Events**: Using polling for job acquisition (simple and reliable)
4. **Lock-based Concurrency**: File-based locking ensures no duplicate processing

### Simplifications

- No job priority queues (can be added)
- No scheduled/delayed jobs (can be added with `run_at` field)
- No web dashboard (CLI-only as per requirements)
- Single-node only (no distributed queue support)

## 🐛 Troubleshooting

### Workers not processing jobs

- Check if workers are running: `node src/cli.js status`
- Verify jobs are in pending state: `node src/cli.js list --state pending`
- Check for stale locks (should auto-expire after 30s)

### Jobs stuck in processing

- Locks automatically expire after 30 seconds
- Manually check storage file if needed: `.queuectl/jobs.json`

### Storage access errors

- Ensure only one instance is accessing the storage files
- Close any open file handles
- Restart workers if needed

## 📝 Job Specification

Each job must contain:

```json
{
  "id": "unique-job-id",
  "command": "echo 'Hello World'",
  "state": "pending",
  "attempts": 0,
  "max_retries": 3,
  "created_at": "2025-11-04T10:30:00Z",
  "updated_at": "2025-11-04T10:30:00Z"
}
```

Required fields for enqueueing:
- `id`: Unique identifier
- `command`: Shell command to execute

Optional fields:
- `max_retries`: Override default retry count (default: 3)

## 🎯 Future Enhancements

Potential improvements (not implemented):

- Job priority queues
- Scheduled/delayed jobs (`run_at` timestamp)
- Job timeout per job
- Job output logging to files
- Metrics and execution statistics
- Web dashboard for monitoring
- Distributed queue support
- Job dependencies

## 📄 License

MIT

## 👤 Author

Built as part of Flam Assessment - Backend Developer Internship Assignment

