import os from "os";

import * as core from "@actions/core";
import semver from "semver";

import {
	archMap,
	cliUrlBuilder,
	getDownloadArch,
	type SupportedPlatform,
} from "../github-action/cli-installer/cli-installer";
import {
	type DockerHubTagsResponse,
	ReleaseChannel,
	type VersionResponse,
} from "./constants";
import { FALLBACK_VERSIONS } from "./fallback-versions";
import { validateVersion } from "./validate";

const APP_UPDATES_URL = "https://app-updates.agilebits.com/latest";
const DOCKER_HUB_TAGS_URL =
	"https://hub.docker.com/v2/repositories/1password/op/tags/?page_size=100&ordering=last_updated";
const FETCH_TIMEOUT_MS = 10_000;
// Newest Docker Hub tags to try before falling back to the baked-in version.
const MAX_DOCKER_HUB_CANDIDATES = 3;

/**
 * Returns the latest version of the 1Password CLI for the given release channel.
 *
 * app-updates.agilebits.com is the canonical source; if it is unavailable, this
 * falls back to the 1password/op Docker Hub image tags.
 * @param channel - The release channel to resolve.
 * @returns The resolved CLI version string.
 */
export const getLatestVersion = async (
	channel: ReleaseChannel,
): Promise<string> => {
	core.info(`Getting ${channel} version number`);
	try {
		return await getLatestVersionFromAppUpdates(channel);
	} catch (appUpdatesError) {
		core.warning(
			`Could not resolve ${channel} version from app-updates.agilebits.com (${String(
				appUpdatesError,
			)}); falling back to Docker Hub`,
		);
		try {
			return await getLatestVersionFromDockerHub(channel);
		} catch (dockerHubError) {
			core.warning(
				`Could not resolve ${channel} version from Docker Hub (${String(
					dockerHubError,
				)}); using the version baked in at build time`,
			);

			// Couldn't get the version from either source, so return the fallback version pinned at last build.
			const fallbackVersion = FALLBACK_VERSIONS[channel];
			validateVersion(fallbackVersion);
			return fallbackVersion;
		}
	}
};

// Resolves the latest version from the canonical app-updates.agilebits.com feed.
const getLatestVersionFromAppUpdates = async (
	channel: ReleaseChannel,
): Promise<string> => {
	const res = await fetch(APP_UPDATES_URL, {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok) {
		throw new Error(`app-updates.agilebits.com returned status ${res.status}`);
	}

	const json = (await res.json()) as VersionResponse;
	const latestStable = json.CLI2?.release?.version;
	const latestBeta = json.CLI2?.beta?.version;
	const version =
		channel === ReleaseChannel.latestBeta ? latestBeta : latestStable;

	if (!version) {
		throw new Error(`No ${channel} versions found`);
	}

	validateVersion(version);

	return version;
};

// Resolves the latest version from the 1password/op Docker Hub image tags.
const getLatestVersionFromDockerHub = async (
	channel: ReleaseChannel,
): Promise<string> => {
	const res = await fetch(DOCKER_HUB_TAGS_URL, {
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!res.ok) {
		throw new Error(`Docker Hub returned status ${res.status}`);
	}

	const json = (await res.json()) as DockerHubTagsResponse;
	const tags = json.results?.map((result) => result.name) ?? [];

	const isBeta = channel === ReleaseChannel.latestBeta;
	const candidates = tags.filter((tag) =>
		isBeta
			? /^\d+\.\d+\.\d+-beta\.\d+$/.test(tag)
			: /^\d+\.\d+\.\d+$/.test(tag),
	);

	// Beta tags like 2.37.0-beta.01 aren't valid semver so strip it only to sort them,
	// then return the original tag unchanged.
	const sorted = candidates
		.map((tag) => ({
			tag,
			normalized: tag.replace(/-beta\.0*(\d+)/, "-beta.$1"),
		}))
		.filter(({ normalized }) => semver.valid(normalized))
		.sort((a, b) => semver.rcompare(a.normalized, b.normalized))
		.map(({ tag }) => tag);

	if (sorted.length === 0) {
		throw new Error(`No ${channel} versions found`);
	}

	// The Docker image can be tagged before the release reaches the download CDN, so
	// the newest tag may not be installable yet. Use the newest one that is.
	for (const version of sorted.slice(0, MAX_DOCKER_HUB_CANDIDATES)) {
		validateVersion(version);
		if (await isPublishedOnCdn(version)) {
			return version;
		}
		core.info(
			`Docker Hub lists ${version} but it is not published on the download CDN yet; trying an older version`,
		);
	}

	throw new Error(
		`None of the ${MAX_DOCKER_HUB_CANDIDATES} newest ${channel} versions on Docker Hub are published on the download CDN`,
	);
};

// Only a definite 404 counts as "not published", so a flaky HEAD request can't
// push the install onto an older version.
const isPublishedOnCdn = async (version: string): Promise<boolean> => {
	const platform = os.platform();
	const arch = archMap[os.arch()];
	if (!(platform in cliUrlBuilder) || !arch) {
		// Unsupported platform or arch: the installer reports that itself.
		return true;
	}
	const url = cliUrlBuilder[platform as SupportedPlatform](
		`v${version}`,
		getDownloadArch(platform, arch),
	);

	try {
		const res = await fetch(url, {
			method: "HEAD",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		return res.status !== 404;
	} catch {
		return true;
	}
};
