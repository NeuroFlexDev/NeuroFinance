import csv
import hashlib
import re
from datetime import datetime
from decimal import Decimal
from io import BytesIO, StringIO
from typing import Dict, Iterable, List, Optional

import pdfplumber
from pdfminer.layout import LAParams

DATE_RE = r"\d{2}\.\d{2}\.\d{4}"
TIME_RE = r"\d{2}:\d{2}"

IGNORED_LINES = {
    "ДАТА ОПЕРАЦИИ (МСК)",
    "КАТЕГОРИЯ",
    "СУММА В РУБЛЯХ",
    "ОСТАТОК СРЕДСТВ",
    "Дата обработки¹ и код авторизации",
    "Описание операции",
    "Сумма в валюте операции²",
    "Сумма в валюте операции",
    "Сумма операции в валюте карты",
    "Дата и время операции",
    "Дата списания",
    "Номер карты",
    "Списания",
    "операции списания",
    "операции в валюте карты",
    "операции",
}

SBER_LINE_RE = re.compile(
    rf"^(?P<date>{DATE_RE})\s+(?P<time>{TIME_RE})\s+(?P<category>.+?)\s+(?P<amount>[+\-]?\d[\d\s]*,\d{{2}})\s+(?P<balance>[+\-]?\d[\d\s]*,\d{{2}})$"
)

SBER_POSTED_RE = re.compile(
    rf"^(?P<posted>{DATE_RE})\s+(?P<code>\d{{6}})(?:\s+(?P<desc>.*))?$"
)

TBANK_ENTRY_RE = re.compile(
    rf"^(?P<op_date>{DATE_RE})\s+(?P<post_date>{DATE_RE})\s+(?P<amount>[+\-]?\d[\d\s]*[.,]\d{{2}}\s?₽?)\s+(?P<card_amount>[+\-]?\d[\d\s]*[.,]\d{{2}}\s?₽?)\s+(?P<desc>.+)$"
)
TBANK_TIMES_RE = re.compile(
    rf"^(?P<op_time>{TIME_RE})\s+(?P<post_time>{TIME_RE})\s*(?P<rest>.*)$"
)


def detect_document_type(pdf: pdfplumber.PDF) -> Optional[str]:
    first_text = pdf.pages[0].extract_text() or ""
    if "Выписка по счёту кредитной карты" in first_text:
        return "sber"
    if "Справка о движении средств" in first_text:
        return "tbank"
    return None


def parse_number(value: str) -> Decimal:
    cleaned = (
        value.replace("₽", "")
        .replace(" ", "")
        .replace("\u00a0", "")
        .replace(",", ".")
    )
    if cleaned in ("", "+", "-"):
        return Decimal("0")
    return Decimal(cleaned)


def read_lines(pdf: pdfplumber.PDF, laparams: Optional[LAParams] = None) -> List[str]:
    lines: List[str] = []
    for page in pdf.pages:
        text = page.extract_text(laparams=laparams)
        if not text:
            continue
        for raw in text.splitlines():
            line = raw.strip()
            if not line:
                continue
            lines.append(line)
    return lines


def to_iso_date(value: str) -> str:
    return datetime.strptime(value, "%d.%m.%Y").date().isoformat()


def parse_sber(pdf: pdfplumber.PDF) -> List[Dict]:
    lines = []
    for line in read_lines(pdf):
        if line in IGNORED_LINES:
            continue
        if line.startswith("Страница") or line.startswith("Продолжение"):
            continue
        if line.startswith("Для проверки") or line.startswith("Действителен"):
            continue
        lines.append(line)

    records: List[Dict] = []
    i = 0
    while i < len(lines):
        match = SBER_LINE_RE.match(lines[i])
        if not match:
            i += 1
            continue
        op_date = match.group("date")
        op_time = match.group("time")
        category = match.group("category").strip()
        amount_raw = match.group("amount")
        balance_raw = match.group("balance")
        i += 1

        posted_date = op_date
        ref_no = ""
        description_parts: List[str] = []
        while i < len(lines):
            next_line = lines[i]
            if SBER_LINE_RE.match(next_line):
                break
            posted_match = SBER_POSTED_RE.match(next_line)
            if posted_match:
                posted_date = posted_match.group("posted")
                ref_no = posted_match.group("code")
                desc = posted_match.group("desc") or ""
                if desc:
                    description_parts.append(desc)
            else:
                description_parts.append(next_line)
            i += 1

        description = " ".join(description_parts).strip()
        amount_value = parse_number(amount_raw.lstrip("+"))
        balance_value = parse_number(balance_raw)
        if amount_raw.startswith("+"):
            withdrawal = Decimal("0")
            deposit = amount_value
        else:
            withdrawal = amount_value if amount_value >= 0 else -amount_value
            deposit = Decimal("0")

        records.append(
            {
                "date": to_iso_date(op_date),
                "time": op_time,
                "category": category,
                "ref": ref_no,
                "posted": to_iso_date(posted_date),
                "withdrawal": f"{withdrawal:.2f}",
                "deposit": f"{deposit:.2f}",
                "balance": f"{balance_value:.2f}",
            }
        )
    return records


def extract_tbank_closing(lines: Iterable[str]) -> Optional[Decimal]:
    closing_re = re.compile(r"Сумма доступного остатка на [\d\.]+:\s*([0-9\s.,]+)\s?₽")
    for line in lines:
        match = closing_re.search(line)
        if match:
            return parse_number(match.group(1))
    return None


def categorize_description(description: str) -> str:
    lower = description.lower()
    mapping = [
        ("инвесткопилка", "Инвестиции"),
        ("кубышк", "Сбережения"),
        ("перевод", "Переводы"),
        ("комиссия", "Комиссии"),
        ("плата за", "Комиссии"),
        ("оплата в dodo", "Рестораны"),
        ("burger", "Рестораны"),
        ("samokat", "Доставка"),
        ("magni", "Супермаркеты"),
        ("pyaterochka", "Супермаркеты"),
        ("t2", "Связь и интернет"),
        ("timeweb", "Онлайн-сервисы"),
        ("boosty", "Онлайн-сервисы"),
    ]
    for substr, cat in mapping:
        if substr in lower:
            return cat
    if "оплата" in lower:
        return "Покупки"
    if "пополнение" in lower:
        return "Пополнения"
    return "Прочее"


def parse_tbank(pdf: pdfplumber.PDF) -> List[Dict]:
    laparams = LAParams(line_overlap=0.5, char_margin=2.0, line_margin=0.3, word_margin=0.1)
    lines = read_lines(pdf, laparams=laparams)

    closing_balance = extract_tbank_closing(lines) or Decimal("0")
    cleaned: List[str] = []
    for line in lines:
        if line in IGNORED_LINES:
            continue
        if line.startswith("АКЦИОНЕРНОЕ") or line.startswith("АО «ТБанк»"):
            continue
        if line.startswith("Пополнения:") or line.startswith("Исх. №"):
            continue
        cleaned.append(line)

    i = 0
    raw_ops: List[Dict] = []
    while i < len(cleaned):
        line = cleaned[i]
        match = TBANK_ENTRY_RE.match(line)
        if not match:
            i += 1
            continue
        op_date = match.group("op_date")
        posted_date = match.group("post_date")
        amount_raw = match.group("amount")
        description = match.group("desc")
        i += 1

        op_time = "00:00"
        posted_time = "00:00"
        if i < len(cleaned):
            time_match = TBANK_TIMES_RE.match(cleaned[i])
            if time_match:
                op_time = time_match.group("op_time")
                posted_time = time_match.group("post_time")
                rest = time_match.group("rest")
                if rest:
                    description += " " + rest
                i += 1

        while i < len(cleaned) and not TBANK_ENTRY_RE.match(cleaned[i]):
            val = cleaned[i]
            if val in ("—",):
                i += 1
                continue
            description += " " + val
            i += 1

        amount = parse_number(amount_raw)
        ref = hashlib.sha1(
            f"{op_date}{posted_date}{amount_raw}{description}".encode("utf-8")
        ).hexdigest()[:12]
        raw_ops.append(
            {
                "date": to_iso_date(op_date),
                "time": op_time,
                "posted": to_iso_date(posted_date),
                "posted_time": posted_time,
                "amount": amount,
                "description": description.strip(),
                "category": categorize_description(description),
                "ref": ref,
            }
        )

    if not raw_ops:
        return []

    total_change = sum((op["amount"] for op in raw_ops), Decimal("0"))
    opening_balance = closing_balance - total_change

    ordered = sorted(
        raw_ops,
        key=lambda x: datetime.strptime(
            f"{x['posted']} {x.get('posted_time', '00:00')}", "%Y-%m-%d %H:%M"
        ),
    )
    current_balance = opening_balance
    records: List[Dict] = []
    for op in ordered:
        current_balance += op["amount"]
        amount = op["amount"]
        if amount >= 0:
            withdrawal = Decimal("0")
            deposit = amount
        else:
            withdrawal = -amount
            deposit = Decimal("0")
        records.append(
            {
                "date": op["date"],
                "category": op["category"],
                "ref": op["ref"],
                "posted": op["posted"],
                "withdrawal": f"{withdrawal:.2f}",
                "deposit": f"{deposit:.2f}",
                "balance": f"{current_balance:.2f}",
            }
        )
    return records


def parse_pdf_bytes(data: bytes) -> List[Dict]:
    with pdfplumber.open(BytesIO(data)) as pdf:
        doc_type = detect_document_type(pdf)
    if doc_type == "sber":
        with pdfplumber.open(BytesIO(data)) as pdf:
            return parse_sber(pdf)
    if doc_type == "tbank":
        with pdfplumber.open(BytesIO(data)) as pdf:
            return parse_tbank(pdf)
    raise ValueError("Неизвестная структура выписки")


def records_to_csv_bytes(records: List[Dict]) -> bytes:
    buffer = StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Date", "Category", "RefNo", "PostedDate", "Withdrawal", "Deposit", "Balance"])
    for row in records:
        writer.writerow(
            [
                row.get("date", ""),
                row.get("category", ""),
                row.get("ref", ""),
                row.get("posted", ""),
                row.get("withdrawal", ""),
                row.get("deposit", ""),
                row.get("balance", ""),
            ]
        )
    return buffer.getvalue().encode("utf-8")


def summarize_records(records: List[Dict]) -> Dict:
    withdrawals = sum(Decimal(row.get("withdrawal", "0") or "0") for row in records)
    deposits = sum(Decimal(row.get("deposit", "0") or "0") for row in records)
    return {
        "rows": len(records),
        "withdrawal_sum": float(withdrawals),
        "deposit_sum": float(deposits),
    }
