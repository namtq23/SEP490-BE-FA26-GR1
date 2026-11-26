# Bộ đánh giá hỏi đáp tài liệu (BE-AQA-07)

Đo chất lượng `POST /ai/ask` với model **thật**, trên DB và kho tri thức hiện tại. Chạy tay, không chạy trong CI.

```bash
npm run ai:eval -- qa                      # mọi file trong cases/
npm run ai:eval -- qa --file=test/ai-eval/qa/examples.json --no-fail
npm run ai:eval -- qa --out=eval-report.json
npm run ai:eval -- qa:export-rated         # câu bị 👎 → from-feedback.json (bản nháp)
```

Cần `AI_ENABLED=true`, `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` trong `.env`, và tài liệu đã được nhúng (`npm run ai:reindex`).

## Mục tiêu (spec BE-AQA §8)

| Chỉ số               | Mục tiêu | Tính trên                               |
| -------------------- | -------- | --------------------------------------- |
| Câu trả lời đúng     | ≥ 85%    | mọi câu (câu bẫy đúng khi trả notFound) |
| Trích dẫn đúng nguồn | ≥ 90%    | câu có khai báo `expect.sources`        |
| Câu bẫy trả notFound | ≥ 90%    | câu có `expect.notFound: true`          |
| Thời gian p95        | < 6 s    | mọi câu không lỗi                       |

## Định dạng `cases/*.json`

Mỗi file là một mảng câu. Bộ cần khoảng **50 câu, trong đó 10 câu bẫy** (tài liệu không có đáp án).

| Trường                  | Ý nghĩa                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                    | Mã duy nhất trong toàn bộ bộ câu                                                                                                                                                                        |
| `question`              | Câu hỏi như saler hỏi (3–1000 ký tự)                                                                                                                                                                    |
| `scope`                 | Tuỳ chọn, như body `/ai/ask`: `quotationId`, `quotationItemId`, `supplierId`, `date`, `includeExpired`                                                                                                  |
| `user`                  | Tuỳ chọn, mã nhân viên hỏi (mặc định `--user`, rồi `SALE-01`)                                                                                                                                           |
| `expect.notFound`       | `true` với câu bẫy                                                                                                                                                                                      |
| `expect.answerContains` | Các ý bắt buộc có trong câu trả lời; so sau khi bỏ dấu, hoa/thường, dấu câu. `2.500.000` khớp `2,500,000`                                                                                               |
| `expect.sources`        | Nguồn đúng `{ sourceType, sourceId, page? }`; ít nhất một trích dẫn phải trỏ vào một nguồn trong danh sách. `sourceType` là loại nguồn nhúng (`CONTRACT_DOC`…) hoặc `PRICE_REPOSITORY` / `PRICING_RULE` |

`examples.json` chỉ minh hoạ định dạng; id và đáp án trong đó **không phải dữ liệu thật**.

## Bổ sung từ phản hồi 👎

`qa:export-rated` xuất câu bị 👎 kèm câu trả lời cũ và góp ý, với `expect` để trống. Người có nghiệp vụ điền đáp án và nguồn đúng, bỏ các trường `draft`, `previousAnswer`, `feedback`, rồi chuyển vào `cases/`.
