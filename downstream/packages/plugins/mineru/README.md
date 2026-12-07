# @sparkelf/dsh-mineru

English | [中文](README.zh.md)

This package adds the `mineru_parse_pdf` model tool to DeepSeek Harness. Official DSH owns file upload, durable storage, message cards, and the read-only path shown to the model. The tool accepts that path, calls the configured MinerU `/file_parse` endpoint, and returns the parsed Markdown plus content-list and extracted-image names.

The request follows the MinerU 4.x contract: the multipart body carries `files` and nothing else, while `tier` and `output_formats` travel as query parameters. 4.x reads every parse option from the query string, so any extra body field is rejected with `Too many fields. Maximum number of fields is 0.`. `tier` is always named and defaults to `basic`, because an unnamed tier lets the server pick `standard`, which measured 17.8 s against 2.0 s for the same one-page PDF (2026-10-15, MinerU 4.0.12). Set `tier` to `flash`, `basic`, `standard`, or `advanced`.

The package has no prompt hook, attachment provider, browser client, or Office parser. Use `@sparkelf/dsh-officecli` for DOCX, XLSX, and PPTX files.

Set `DSH_MINERU_ENDPOINT` to the synchronous MinerU endpoint. The bundle stays disabled when the variable is absent.
