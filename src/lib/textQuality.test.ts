import { describe, expect, it } from "vitest";
import { garbledScore, isGarbledToken, mergeExtractWarning, textQualityWarning } from "./textQuality";

describe("isGarbledToken", () => {
  it("flags long consonant soup", () => {
    expect(isGarbledToken("AHDHDIKKSBH")).toBe(true);
    expect(isGarbledToken("xqztrmnp")).toBe(true);
  });
  it("leaves ordinary words alone", () => {
    expect(isGarbledToken("payments")).toBe(false);
    expect(isGarbledToken("Stripe")).toBe(false);
    expect(isGarbledToken("PCI")).toBe(false);
  });
});

describe("garbledScore / textQualityWarning", () => {
  it("accepts clean prose", () => {
    const text = "Every card payment involves five parties: the cardholder, the merchant, the acquirer, the issuer and the card network.";
    expect(garbledScore(text)).toBeLessThan(0.2);
    expect(textQualityWarning(text)).toBeUndefined();
  });
  it("warns on letter salad mixed into a page", () => {
    const text = "AHDHDIKKSBH XQZTRMNP BCDFGKLM QWRTYPZX VBNMKLJH ZXCVBNML ASDFGHJK QWERTYUI OPASDFGH. " +
      "More noise: PLKJHGFD MNBVCXZQ ASDFZXCV QAZWSXED RFVTGBYH.";
    expect(garbledScore(text)).toBeGreaterThanOrEqual(0.45);
    expect(textQualityWarning(text)).toMatch(/garbled/);
  });
  it("keeps an existing extraction warning", () => {
    expect(mergeExtractWarning("fine text here with enough letters", "Only a little text was found.")).toBe("Only a little text was found.");
  });
});
