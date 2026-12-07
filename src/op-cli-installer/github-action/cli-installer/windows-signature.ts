import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

// Identifying field of 1Password's Authenticode signing cert for op.exe.
// See https://www.1password.dev/cli/verify.
export const WINDOWS_SIGNER_SUBJECT_CN = "Agilebits";

const defaultPowerShellRunner = async (script: string): Promise<string> => {
	const { stdout } = await execFileAsync("powershell.exe", [
		"-NoProfile",
		"-NonInteractive",
		"-Command",
		script,
	]);
	return stdout;
};

// Verifies op.exe's Authenticode signature against 1Password's signing cert.
// Throws unless the signature is cryptographically valid and the signer is AgileBits.
export const verifyAuthenticodeSignature = async (
	opExePath: string,
	runPowerShell: (script: string) => Promise<string> = defaultPowerShellRunner,
): Promise<void> => {
	const escapedPath = opExePath.replace(/'/g, "''");
	const script = [
		`$ErrorActionPreference = 'Stop'`,
		`$sig = Get-AuthenticodeSignature -LiteralPath '${escapedPath}'`,
		`"Status=$($sig.Status)"`,
		`"SignerCN=$(if ($sig.SignerCertificate) { $sig.SignerCertificate.GetNameInfo('SimpleName', $false) })"`,
		`"Subject=$($sig.SignerCertificate.Subject)"`,
	].join("; ");

	const output = await runPowerShell(script);
	const outputLines = output.split("\n").map((l) => l.trim());

	const fieldValue = (prefix: string): string | undefined => {
		const matchingLine = outputLines.find((l) => l.startsWith(prefix));
		if (!matchingLine) {
			return undefined;
		}
		return matchingLine.slice(prefix.length);
	};

	// Reject unsigned or tampered binaries.
	const status = fieldValue("Status=");
	if (status !== "Valid") {
		throw new Error(
			`Authenticode status is ${status ?? "unknown"}, expected Valid.\nGet-AuthenticodeSignature output:\n${output}`,
		);
	}

	// Confirm the signer is AgileBits, not some other publisher. Exact match on the simple
	// name (the CN), so a lookalike Subject like "CN=EvilCN=Agilebits, ..." doesn't pass.
	if (fieldValue("SignerCN=") !== WINDOWS_SIGNER_SUBJECT_CN) {
		const subject = fieldValue("Subject=") ?? "";
		throw new Error(
			`1Password CLI signature verification failed: signer Subject (${subject}) does not have CN=${WINDOWS_SIGNER_SUBJECT_CN}. ` +
				"If 1Password has rotated or renamed their signing identity, this action needs to be updated — please file an issue at https://github.com/1Password/load-secrets-action/issues.",
		);
	}
};
