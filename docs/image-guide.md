# Protect an image

Use PromptVeil to mask sensitive text in a screenshot before sharing it with an AI chat, a coding agent, or another app. All scanning happens on your device.

## Try it with a sample

1. [Download the fictional support screenshot](assets/image-guide/sample-support-screenshot.png).
2. Open the PromptVeil web app or the extension's private composer.
3. Select **Attach image** and choose the PNG. You can also paste a screenshot or drop a file into the composer.
4. Review the preview. The customer ID and email should be covered. The **$48 refund** should remain visible.
5. Drag over any details the scan missed. For precise placement, open **Add a mask manually** and enter pixel coordinates.
6. Select **Copy protected image** or **Download protected PNG**. On supported phones, **Share protected image** opens the system share sheet with the protected copy.

![PromptVeil extension with the Attach image button visible](assets/image-guide/attach-image.png)

![PromptVeil preview with opaque masks over the fictional ID and email](assets/image-guide/review-masks.png)

## Attach to an AI chat or coding agent

Attach the protected PNG the same way you attach an ordinary image. Any chat or agent that accepts PNG files can use this output.

If Codex is routed through the [PromptVeil relay](install.md#codex-relay), attach the source image normally. The relay automatically inspects supported embedded PNG/JPEG data before it reaches the model. Other clients can use this route if they support a configurable OpenAI Responses API endpoint and send supported inline image data. Direct agent connections, native text hooks, remote image URLs, and opaque file IDs do not provide equivalent automatic image coverage.

## Use from a terminal

After installing the CLI, run:

```sh
promptveil protect-image --file ./sample-support-screenshot.png --out ./protected.png
```

Open the result before attaching it. An uncertain scan prompts you to review manually in the composer. See [exit codes and output rules](cli.md#protect-an-image).

## Install on Android

Open the web composer in Chrome. Select **Install PromptVeil** if it appears. Otherwise, open Chrome's menu and choose **Install app** or **Add to Home screen**. Look for the **PromptVeil** icon in the launcher or on your home screen.

## Scan limits

Use PNG or JPEG files up to 12 MiB, 8192 pixels on either side, and 12 million pixels total. OCR is designed for printed English. Small, blurred, rotated, handwritten, and non-English text can be missed. Faces and QR codes need manual masks. If there are no suggested masks or the scan fails, add a mask before exporting.
