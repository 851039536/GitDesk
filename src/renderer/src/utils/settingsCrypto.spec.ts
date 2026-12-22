import { describe, expect, it } from "vitest"
import {
  decryptSetting,
  decryptSettingStrict,
  encryptSettingStrict,
} from "./settingsCrypto"

describe("设置凭据的严格加解密", () => {
  it("严格加解密可还原凭据，并保留未加密的旧值兼容", async () => {
    const encrypted = await encryptSettingStrict("secret-value")
    expect(encrypted).not.toContain("secret-value")
    await expect(decryptSettingStrict(encrypted)).resolves.toBe("secret-value")
    await expect(decryptSettingStrict("legacy-plain")).resolves.toBe("legacy-plain")
  })

  it("损坏密文严格报错，原宽松入口只保留给明确的兼容调用方", async () => {
    await expect(decryptSettingStrict("enc:broken")).rejects.toThrow()
    await expect(decryptSetting("enc:broken")).resolves.toBe("enc:broken")
  })
})
