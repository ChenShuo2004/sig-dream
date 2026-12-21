export class MissingProviderCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingProviderCredentialsError';
  }
}

export class VideoRecoveryAccessError extends Error {
  readonly status: 401 | 403;

  constructor(status: 401 | 403) {
    super(status === 401
      ? 'Sign in to recover the video / 请登录后取回视频'
      : 'Switch to the original account and workspace / 请切回原账号和工作区');
    this.name = 'VideoRecoveryAccessError';
    this.status = status;
  }
}

export class VideoPendingError extends Error {
  readonly taskId: string;
  readonly timedOut: boolean;

  constructor(taskId: string, timedOut: boolean) {
    super(
      (timedOut ? 'Local wait timed out. ' : '') +
      `Cloud video task ${taskId} may still be processing and may incur charges. Check the original task in Jobs. Do not submit another order. ` +
      (timedOut ? '本地等待超时。' : '') +
      `云端视频任务（${taskId}）可能仍在处理中，仍可能扣费。请在任务队列继续查询原任务，请勿重复下单。`,
    );
    this.name = 'VideoPendingError';
    this.taskId = taskId;
    this.timedOut = timedOut;
  }
}
