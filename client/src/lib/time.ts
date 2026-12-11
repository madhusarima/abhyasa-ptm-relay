// Wall-clock time of a moment, as people say it at the school (for example 10:42 am).
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
