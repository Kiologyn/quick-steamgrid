import { useEffect, useState } from 'react';

// Phase 0 report: every check writes its result here; the backend saves it to
// Steam/millennium/config/quick-steamgrid/spike-report-<time>.json.

export const report: Record<string, unknown> = { started: new Date().toISOString() };

// One file per Steam session, so a restart does not wipe the previous results.
export const reportName = `spike-report-${(report.started as string).replace(/\D/g, '').slice(0, 14)}`;

const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleSave() {
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => {
		backend.spike_save_report(reportName, JSON.stringify(report, null, 2)).catch((e: unknown) => console.error('[QSG] save report', e));
	}, 400);
}

export function record(key: string, value: unknown) {
	report[key] = { at: new Date().toISOString(), value };
	listeners.forEach((fn) => fn());
	scheduleSave();
}

export function errorInfo(e: unknown) {
	return e instanceof Error ? { error: e.message, stack: e.stack?.split('\n').slice(0, 4).join(' | ') } : { error: String(e) };
}

/** Runs a check and records its result or error under `key`. */
export async function step(key: string, fn: () => unknown | Promise<unknown>) {
	try {
		const value = await fn();
		record(key, value);
		return value;
	} catch (e) {
		record(key, errorInfo(e));
		return undefined;
	}
}

export function useReport() {
	const [, setTick] = useState(0);
	useEffect(() => {
		const fn = () => setTick((x) => x + 1);
		listeners.add(fn);
		return () => {
			listeners.delete(fn);
		};
	}, []);
	return report;
}

/** Millennium 3.7 hands Lua's JSON strings over already parsed; older versions pass the string. */
export async function callJson<T = any>(promise: Promise<unknown>): Promise<T> {
	const value = await promise;
	return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}
