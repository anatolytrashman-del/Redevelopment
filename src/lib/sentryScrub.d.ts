export declare function scrubString(value: string): string;
export declare function scrubEvent<T extends object>(event: T): T;
export declare function hideMessages<T extends object>(event: T): T;
export declare const NO_DATA: {
  userInfo: boolean; cookies: boolean; httpHeaders: boolean; httpBodies: never[]; urlQueryParams: boolean; databaseQueryData: boolean;
  queues: boolean; stackFrameVariables: boolean;
};
export declare const TRACES_SAMPLE_RATE: number;
