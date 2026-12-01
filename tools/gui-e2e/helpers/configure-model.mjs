import { STUB_BASE } from "./stub.mjs";

/** Fill the first-run model form with the stub server and save (the same flow a user follows). */
export async function configureModel(base = STUB_BASE) {
  const provider = await $("#model-provider");
  await provider.waitForClickable({ timeout: 60_000 }); // the first run lists the providers from the core
  await provider.click();
  await $("//*[@role='option'][contains(., 'Khác')]").click();
  await $("#model-api-base").setValue(base);
  await $("#model-name").setValue("stub");
  await $("#model-key").setValue("sk-e2e-not-a-real-key");
  await $("//button[contains(., 'Lưu và kiểm tra')]").click();
  const result = await $("//span[(@role='status' or @role='alert') and (contains(., 'phản hồi') or contains(., 'Không kiểm được'))]");
  await result.waitForExist({ timeout: 60_000 });
  return result;
}
