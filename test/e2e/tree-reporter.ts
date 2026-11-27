import type { Reporter, TestCase, TestModule, TestRunEndReason, TestSuite } from 'vitest/node';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';

const writeLine = (line = '') => {
  process.stdout.write(`${line}\n`);
};

/**
 * Reporter dạng cây (nhóm theo `describe` → `it` kèm thời gian chạy) để dễ chụp/xuất báo cáo E2E.
 */
export class TreeReporter implements Reporter {
  private passedFiles = 0;
  private failedFiles = 0;
  private passedTests = 0;
  private failedTests = 0;
  private skippedTests = 0;
  private startTime = 0;

  onTestRunStart(): void {
    this.passedFiles = 0;
    this.failedFiles = 0;
    this.passedTests = 0;
    this.failedTests = 0;
    this.skippedTests = 0;
    this.startTime = Date.now();
  }

  onTestModuleEnd(testModule: TestModule): void {
    const state = testModule.state();
    if (state === 'failed') this.failedFiles += 1;
    else this.passedFiles += 1;

    writeLine(`\n${DIM}${testModule.relativeModuleId}${RESET}`);
    for (const child of testModule.children) {
      this.printNode(child, 1);
    }
  }

  onTestRunEnd(
    _testModules: ReadonlyArray<TestModule>,
    unhandledErrors: ReadonlyArray<unknown>,
    reason: TestRunEndReason,
  ): void {
    const durationSec = ((Date.now() - this.startTime) / 1000).toFixed(2);
    const totalFiles = this.passedFiles + this.failedFiles;
    const totalTests = this.passedTests + this.failedTests + this.skippedTests;

    writeLine();
    const fileParts = [`${GREEN}${this.passedFiles} passed${RESET}`];
    if (this.failedFiles > 0) fileParts.unshift(`${RED}${this.failedFiles} failed${RESET}`);
    writeLine(` Test Files  ${fileParts.join(' | ')} (${totalFiles})`);

    const testParts = [`${GREEN}${this.passedTests} passed${RESET}`];
    if (this.failedTests > 0) testParts.unshift(`${RED}${this.failedTests} failed${RESET}`);
    if (this.skippedTests > 0) testParts.push(`${YELLOW}${this.skippedTests} skipped${RESET}`);
    writeLine(`      Tests  ${testParts.join(' | ')} (${totalTests})`);
    writeLine(`   Duration  ${durationSec}s`);

    if (unhandledErrors.length > 0 || reason === 'failed') {
      writeLine(`${RED}Run finished with errors (${reason}).${RESET}`);
    }
  }

  private printNode(node: TestSuite | TestCase, depth: number): void {
    const indent = '  '.repeat(depth);
    if (node.type === 'suite') {
      writeLine(`${indent}${GREEN}${node.name}${RESET}`);
      for (const child of node.children) {
        this.printNode(child, depth + 1);
      }
      return;
    }

    const result = node.result();
    const duration = Math.round(node.diagnostic()?.duration ?? 0);
    if (result.state === 'passed') {
      this.passedTests += 1;
      writeLine(`${indent}${GREEN}✓${RESET} ${DIM}${node.name}${RESET} ${RED}(${duration}ms)${RESET}`);
    } else if (result.state === 'failed') {
      this.failedTests += 1;
      writeLine(`${indent}${RED}× ${node.name} (${duration}ms)${RESET}`);
      for (const err of result.errors ?? []) {
        writeLine(`${indent}  ${RED}${err.message}${RESET}`);
      }
    } else {
      this.skippedTests += 1;
      writeLine(`${indent}${YELLOW}- ${node.name}${RESET}`);
    }
  }
}

