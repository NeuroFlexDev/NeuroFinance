#!/usr/bin/env python3
"""
Конвертация банковских pdf-выписок (Сбербанк, Т-Банк) в целевой CSV формат
Date,Category,RefNo,Date,Withdrawal,Deposit,Balance.
"""

import argparse
import sys
from pathlib import Path
from typing import List

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.append(str(ROOT))

from backend.app.services import statement_parser  # noqa: E402


def main():
    parser = argparse.ArgumentParser(
        description="Конвертация pdf-выписок (Сбер, Т-Банк) в целевой CSV."
    )
    parser.add_argument(
        "input",
        help="Путь к pdf-файлу или директории с pdf",
    )
    parser.add_argument(
        "--output",
        default="artifacts/transactions_from_pdf.csv",
        help="Путь к итоговому CSV (по умолчанию artifacts/transactions_from_pdf.csv)",
    )
    args = parser.parse_args()

    source = Path(args.input)
    files: List[Path]
    if source.is_dir():
        files = sorted(source.glob("*.pdf"))
    else:
        files = [source]

    aggregate = []
    for pdf_path in files:
        if not pdf_path.exists():
            print(f"[WARN] Файл не найден: {pdf_path}")
            continue
        print(f"[INFO] Обработка {pdf_path}")
        data = pdf_path.read_bytes()
        aggregate.extend(statement_parser.parse_pdf_bytes(data))

    if not aggregate:
        print("[WARN] Не удалось извлечь операции.")
        return

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(statement_parser.records_to_csv_bytes(aggregate))
    print(f"[OK] Сохранено {len(aggregate)} строк в {output_path}")


if __name__ == "__main__":
    main()
