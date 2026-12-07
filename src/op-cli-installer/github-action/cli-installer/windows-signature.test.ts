import { verifyAuthenticodeSignature } from "./windows-signature";

describe("verifyAuthenticodeSignature", () => {
	const OP_EXE = "C:\\op\\op.exe";

	const buildAuthenticodeOutput = ({
		status = "Valid",
		signerCn = "Agilebits",
	}: { status?: string; signerCn?: string } = {}): string =>
		[
			`Status=${status}`,
			`SignerCN=${signerCn}`,
			`Subject=CN=${signerCn}, O=Agilebits, C=CA`,
		].join("\n") + "\n";

	const powershellRunner = (output: string) =>
		jest.fn<Promise<string>, [string]>().mockResolvedValue(output);

	it("passes for a valid AgileBits-signed binary", async () => {
		const runner = powershellRunner(buildAuthenticodeOutput());
		await expect(
			verifyAuthenticodeSignature(OP_EXE, runner),
		).resolves.toBeUndefined();
	});

	it("throws if Status is not Valid (unsigned or tampered)", async () => {
		const runner = powershellRunner(
			buildAuthenticodeOutput({ status: "HashMismatch" }),
		);
		await expect(verifyAuthenticodeSignature(OP_EXE, runner)).rejects.toThrow(
			/Authenticode status is HashMismatch/,
		);
	});

	it("throws if the signer is not AgileBits", async () => {
		const runner = powershellRunner(
			buildAuthenticodeOutput({ signerCn: "EvilCN=Agilebits" }),
		);
		await expect(verifyAuthenticodeSignature(OP_EXE, runner)).rejects.toThrow(
			/does not have CN=Agilebits/,
		);
	});
});
