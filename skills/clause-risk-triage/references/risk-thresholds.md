# Commercial Risk & Routing Thresholds

- **Finance Gate**: Triggered when `discountPercent > 15`, `acvUsd >= 100000`, or payment terms are `NET_60` / `NET_90`.
- **Legal Gate**: Triggered when any non-standard clause redline is present (`UNCAPPED_LIABILITY`, `CUSTOM_INDEMNITY`, `AUTO_RENEWAL_OPTOUT`, `CUSTOM_DPA`) or total risk score `>= 35`.
- **InfoSec Gate**: Triggered when `CUSTOM_DPA` or non-standard data residency is requested.
- **VP Deal Desk Gate**: Final join node triggered when total risk score `>= 70`, `acvUsd >= 250000`, or `discountPercent > 25`.
