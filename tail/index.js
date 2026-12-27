// Writes one Analytics Engine data point per blog invocation: long-term metrics that complement the
// 7-day Workers Logs. No IP address, user agent or query string is stored. Workers Cache hits never run
// the blog Worker, so they are not counted here.
export default {
	tail(events, env) {
		for (const item of events) env.METRICS.writeDataPoint(dataPoint(item));
	},
};

export function dataPoint({ event, outcome, exceptions, cpuTime, wallTime }) {
	const request = event?.request;
	const path = request ? new URL(request.url).pathname : "";
	const kind = request ? "fetch" : event?.cron ? "cron" : event?.rpcMethod ? "rpc" : "other";
	const status = event?.response?.status ?? 0;
	return {
		indexes: [kind],
		// blob1..blob7
		blobs: [
			outcome,
			request?.method ?? "",
			path.slice(0, 512),
			request?.cf?.colo ?? "",
			request?.cf?.country ?? "",
			exceptions?.[0]?.name ?? "",
			event?.cron ?? event?.rpcMethod ?? "",
		],
		// double1..double4
		doubles: [status, cpuTime ?? 0, wallTime ?? 0, outcome !== "ok" || status >= 500 ? 1 : 0],
	};
}
