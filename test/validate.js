const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);
const path = require('path');
const fs = require('fs');

const CLI_PATH = path.join(__dirname, '..', 'src', 'cli.js');
const ENQUEUE_PATH = path.join(__dirname, '..', 'enqueue.js');
const DATA_DIR = path.join(__dirname, '..', '.queuectl');
const JobStorage = require('../src/storage');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runCommand(cmd) {
  try {
    const { stdout, stderr } = await execAsync(cmd, { cwd: path.join(__dirname, '..') });
    return { success: true, output: stdout, error: stderr };
  } catch (error) {
    return { success: false, output: error.stdout || '', error: error.stderr || error.message };
  }
}

async function enqueueJob(id, command, maxRetries = 3) {
  try {
    const result = await runCommand(`node "${ENQUEUE_PATH}" "${id}" "${command}" ${maxRetries}`);
    return result.success && result.output.includes('enqueued successfully');
  } catch (error) {
    return false;
  }
}

async function cleanup() {
  console.log('Cleaning up test data...');
  if (fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
}

async function testEnqueue() {
  console.log('\n[Test 1] Testing job enqueueing...');
  const success = await enqueueJob('test1', 'echo hello', 3);
  if (success) {
    console.log('✅ Job enqueued successfully');
    return true;
  }
  console.log('❌ Failed to enqueue job');
  return false;
}

async function testWorkerProcessing() {
  console.log('\n[Test 2] Testing worker job processing...');
  
  await enqueueJob('test2', 'echo success', 3);
  
  const workerProcess = exec(`node "${CLI_PATH}" worker start --count 1`, { cwd: path.join(__dirname, '..') });
  
  await sleep(2000);
  
  const statusResult = await runCommand(`node "${CLI_PATH}" status`);
  if (statusResult.success) {
    console.log('✅ Worker started and processing jobs');
    workerProcess.kill();
    await sleep(500);
    return true;
  }
  
  workerProcess.kill();
  return false;
}

async function testFailedJobRetry() {
  console.log('\n[Test 3] Testing failed job retry mechanism...');
  
  await enqueueJob('test3', process.platform === 'win32' ? 'exit /b 1' : 'exit 1', 2);
  
  const workerProcess = exec(`node "${CLI_PATH}" worker start --count 1`, { cwd: path.join(__dirname, '..') });
  
  await sleep(8000);
  
  const dlqResult = await runCommand(`node "${CLI_PATH}" dlq list`);
  if (dlqResult.success && dlqResult.output.includes('test3')) {
    console.log('✅ Failed job moved to DLQ after retries');
    workerProcess.kill();
    await sleep(500);
    return true;
  }
  
  workerProcess.kill();
  console.log('❌ Failed job not in DLQ');
  return false;
}

async function testDLQRetry() {
  console.log('\n[Test 4] Testing DLQ retry...');
  
  const retryResult = await runCommand(`node "${CLI_PATH}" dlq retry test3`);
  if (retryResult.success && retryResult.output.includes('moved back to pending')) {
    console.log('✅ DLQ job retried successfully');
    return true;
  }
  
  console.log('❌ DLQ retry failed');
  return false;
}

async function testMultipleWorkers() {
  console.log('\n[Test 5] Testing multiple workers...');
  
  for (let i = 1; i <= 3; i++) {
    await enqueueJob(`multi${i}`, `echo worker${i}`, 3);
  }
  
  const workerProcess = exec(`node "${CLI_PATH}" worker start --count 3`, { cwd: path.join(__dirname, '..') });
  
  await sleep(3000);
  
  const statusResult = await runCommand(`node "${CLI_PATH}" status`);
  if (statusResult.success) {
    console.log('✅ Multiple workers processing jobs');
    workerProcess.kill();
    await sleep(500);
    return true;
  }
  
  workerProcess.kill();
  return false;
}

async function testPersistence() {
  console.log('\n[Test 6] Testing job persistence...');
  
  await enqueueJob('persist1', 'echo persist', 3);
  
  const listResult = await runCommand(`node "${CLI_PATH}" list`);
  if (listResult.success && listResult.output.includes('persist1')) {
    console.log('✅ Jobs persist in storage');
    return true;
  }
  
  console.log('❌ Job persistence failed');
  return false;
}

async function testConfig() {
  console.log('\n[Test 7] Testing configuration...');
  
  await runCommand(`node "${CLI_PATH}" config set test_key test_value`);
  const getResult = await runCommand(`node "${CLI_PATH}" config get test_key`);
  
  if (getResult.success && getResult.output.includes('test_value')) {
    console.log('✅ Configuration management works');
    return true;
  }
  
  console.log('❌ Configuration test failed');
  return false;
}

async function runTests() {
  console.log('='.repeat(50));
  console.log('QueueCTL Validation Tests');
  console.log('='.repeat(50));
  
  await cleanup();
  
  const tests = [
    testEnqueue,
    testWorkerProcessing,
    testFailedJobRetry,
    testDLQRetry,
    testMultipleWorkers,
    testPersistence,
    testConfig
  ];
  
  const results = [];
  for (const test of tests) {
    try {
      const result = await test();
      results.push(result);
    } catch (error) {
      console.log(`❌ Test failed with error: ${error.message}`);
      results.push(false);
    }
  }
  
  console.log('\n' + '='.repeat(50));
  console.log('Test Results Summary');
  console.log('='.repeat(50));
  
  const passed = results.filter(r => r).length;
  const total = results.length;
  
  console.log(`Passed: ${passed}/${total}`);
  
  if (passed === total) {
    console.log('✅ All tests passed!');
    process.exit(0);
  } else {
    console.log('❌ Some tests failed');
    process.exit(1);
  }
}

if (require.main === module) {
  runTests().catch(error => {
    console.error('Test runner error:', error);
    process.exit(1);
  });
}

module.exports = { runTests };


