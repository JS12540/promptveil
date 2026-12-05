# Protect an image

Use PromptVeil to mask sensitive text in a screenshot before sharing it with an AI chat, a coding agent, or another app. All scanning happens on your device.

## Attach directly in a chat

With PromptVeil enabled and site access allowed, use the chat's normal file picker, paste an image, or drop it onto the chat page. PromptVeil holds the original while it scans locally. When the scan can locate supported sensitive text, PromptVeil masks those pixels and automatically attaches a protected PNG. An image that passes the scan with no findings also continues as a newly encoded PNG.

Possible identity documents, bank statements, and uncertain or unsupported files stay blocked with an on-page notice. If any file in a selection is blocked, that whole selection stays out of the chat. For a blocked screenshot you still need to share, use the private composer to mask and review it, then attach the reviewed PNG directly. Review both sides, portraits, and machine-readable codes on government documents.

When the first scan struggles with small or dark text, PromptVeil retries with a larger, higher-contrast copy within the image limits. If enough text is readable, it masks the remaining low-confidence words along with detected sensitive text. The new PNG preserves the original appearance outside masked regions. If too little text is readable, the original stays blocked and you can review it in the side panel.

## See automatic masking and blocking

1. [Download the fictional support ticket](assets/image-guide/native-attachment-before.png) and attach it in the chat using the file picker, paste, or drag-and-drop.
2. The protected PNG attaches automatically. The fictional customer ID and email are covered with opaque masks, and the $48 refund remains visible.
3. [Download the fictional ID specimen](assets/image-guide/identity-sample.png) and try the same action. PromptVeil shows a possible identity document notice and keeps the file out of the chat.

The before and after images were captured using the packaged extension on a simulated chat page.

![Original fictional support ticket with sample customer ID and email](assets/image-guide/native-attachment-before.png)

![Actual replacement PNG with opaque redactions and the $48 refund intact](assets/image-guide/native-attachment-after.png)

![Fictional Aadhaar-style specimen blocked by the attachment guard](assets/image-guide/identity-sample.png)

## Try it with a sample

1. [Download the fictional support screenshot](assets/image-guide/sample-support-screenshot.png).
2. Open the PromptVeil web app or the extension's private composer.
3. Select **Attach image** and choose the PNG. You can also paste a screenshot or drop a file into the composer.
4. Review the preview. The customer ID and email should be covered. The **$48 refund** should remain visible.
5. Drag over any details the scan missed. For precise placement, open **Add a mask manually** and enter pixel coordinates.
6. In the extension side panel on a supported chat, confirm that you reviewed the masks and select **Attach reviewed PNG to chat**. Check that the PNG appears in the draft before sending.
7. For other apps, select **Copy protected image** or **Download protected PNG**. On supported phones, **Share protected image** opens the system share sheet with the protected copy.

![PromptVeil extension with the Attach image button visible](assets/image-guide/attach-image.png)

![PromptVeil preview with opaque masks over the fictional ID and email](assets/image-guide/review-masks.png)

## Attach to an AI chat or coding agent

Attach the protected PNG the same way you attach an ordinary image. Any chat or agent that accepts PNG files can use this output.

If Codex is routed through the [PromptVeil relay](install.md#codex-relay), attach the source image normally. The relay automatically inspects supported embedded PNG/JPEG data before it reaches the model. Other clients can use this route if they support a configurable OpenAI Responses API endpoint and send supported inline image data. Direct agent connections, native text hooks, remote image URLs, and opaque file IDs do not provide equivalent automatic image coverage.

The installed Cursor prompt hook also blocks suspect images when Cursor includes the local attachment path in its hook payload. See the [agent coverage details](agents.md).

## Use from a terminal

After installing the CLI, run:

```sh
promptveil protect-image --file ./sample-support-screenshot.png --out ./protected.png
```

Open the result before attaching it. An uncertain scan prompts you to review manually in the composer. See [exit codes and output rules](cli.md#protect-an-image).

## Install on Android

Open the web composer in Chrome. Select **Install PromptVeil** if it appears. Otherwise, open Chrome's menu and choose **Install app** or **Add to Home screen**. Look for the **PromptVeil** icon in the launcher or on your home screen.

## Scan limits

Use PNG or JPEG files up to 12 MiB, 8192 pixels on either side, and 12 million pixels total. The native chat guard can hold up to two files per action. The relay and Cursor hook use a 4 MiB image limit. OCR uses English first and runs a bundled Devanagari-script fallback when that scan is incomplete or signals an Indian identity document. That model covers Hindi, Marathi, Nepali, Sanskrit, and English, but not all Indian or world scripts. Tested document signals include passports and machine-readable lines, US employment authorization and Social Security cards, UK driving licences, EU identity and residence cards, Canadian permanent resident cards, Australian ImmiCards, New Zealand driver licences, and Indian Aadhaar and PAN cards. Small, blurred, rotated, handwritten, and unsupported-language text can be missed. Face portraits and QR codes are not automatically redacted yet; add masks for them manually. If there are no suggested masks or the scan is uncertain, keep the original blocked and review or redact it before exporting.
