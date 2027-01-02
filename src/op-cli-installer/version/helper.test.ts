import os from "os";

import { ReleaseChannel } from "./constants";
import { FALLBACK_VERSIONS } from "./fallback-versions";
import { getLatestVersion } from "./helper";

const appUpdatesResponse = {
	// eslint-disable-next-line @typescript-eslint/naming-convention
	CLI2: {
		release: { version: "2.31.0" },
		beta: { version: "2.32.0-beta.01" },
	},
};

const dockerHubResponse = {
	results: [
		{ name: "latest" },
		{ name: "2" },
		{ name: "2-beta" },
		{ name: "2.35.0" },
		{ name: "2.34.1" },
		{ name: "2.37.0-beta.01" },
		{ name: "2.37.0-beta.02" },
		{ name: "2.36.0-beta.03" },
	],
};

const okResponse = (json: unknown): Response =>
	({
		ok: true,
		status: 200,
		// eslint-disable-next-line @typescript-eslint/require-await
		json: async () => json,
	}) as Response;

const cdnResponse = (status: number): Response =>
	({ ok: status < 400, status }) as Response;

describe("getLatestVersion", () => {
	beforeEach(() => {
		jest.restoreAllMocks();
	});

	it("should return latest stable version from app-updates", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce(okResponse(appUpdatesResponse));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.31.0");
	});

	it("should return latest beta version from app-updates", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce(okResponse(appUpdatesResponse));

		const version = await getLatestVersion(ReleaseChannel.latestBeta);
		expect(version).toBe("2.32.0-beta.01");
	});

	it("should fall back to Docker Hub for stable when app-updates is down", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
	});

	it("should fall back to Docker Hub for beta when app-updates is down", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latestBeta);
		expect(version).toBe("2.37.0-beta.02");
	});

	it("should fall back to Docker Hub when app-updates rejects", async () => {
		jest
			.spyOn(global, "fetch")
			.mockRejectedValueOnce(new Error("network error"))
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
	});

	it("should fall back to Docker Hub when app-updates returns no version", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce(okResponse({}))
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
	});

	it("should use the baked-in version when both app-updates and Docker Hub are unavailable", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response);

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe(FALLBACK_VERSIONS.latest);
	});

	it("should use the baked-in version when Docker Hub has no matching versions", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse({ results: [{ name: "latest" }] }));

		const version = await getLatestVersion(ReleaseChannel.latestBeta);
		expect(version).toBe(FALLBACK_VERSIONS["latest-beta"]);
	});

	it("should skip a Docker Hub version that is not on the download CDN yet", async () => {
		const fetchSpy = jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(404))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.34.1");
		expect(fetchSpy).toHaveBeenLastCalledWith(
			expect.stringMatching(
				/^https:\/\/cache\.agilebits\.com\/dist\/1P\/op2\/pkg\/v2\.34\.1\//,
			),
			expect.objectContaining({ method: "HEAD" }),
		);
	});

	it("should check at most 3 Docker Hub versions against the download CDN", async () => {
		const fetchSpy = jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(
				okResponse({
					results: ["2.40.0", "2.39.0", "2.38.0", "2.37.0"].map((name) => ({
						name,
					})),
				}),
			)
			.mockResolvedValue(cdnResponse(404));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe(FALLBACK_VERSIONS.latest);
		// app-updates + Docker Hub + 3 HEAD checks
		expect(fetchSpy).toHaveBeenCalledTimes(5);
	});

	it("should keep the Docker Hub version when the download CDN check itself fails", async () => {
		jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockRejectedValueOnce(new TypeError("fetch failed"));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
	});

	it("should skip the download CDN check on an unsupported architecture", async () => {
		jest.spyOn(os, "arch").mockReturnValue("mips");
		const fetchSpy = jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
		// app-updates + Docker Hub, no HEAD check
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it("should check the amd64 build on the download CDN on Windows ARM64", async () => {
		jest.spyOn(os, "platform").mockReturnValue("win32");
		jest.spyOn(os, "arch").mockReturnValue("arm64");
		const fetchSpy = jest
			.spyOn(global, "fetch")
			.mockResolvedValueOnce({ ok: false, status: 503 } as Response)
			.mockResolvedValueOnce(okResponse(dockerHubResponse))
			.mockResolvedValueOnce(cdnResponse(200));

		const version = await getLatestVersion(ReleaseChannel.latest);
		expect(version).toBe("2.35.0");
		expect(fetchSpy).toHaveBeenLastCalledWith(
			expect.stringContaining("op_windows_amd64_v2.35.0.zip"),
			expect.objectContaining({ method: "HEAD" }),
		);
	});
});
