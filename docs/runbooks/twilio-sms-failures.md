# Runbook: Twilio SMS failures

1. Filter `outbound_messages` by `status = failed` and Twilio `error_code`.
2. For SHAFT / compliance blocks, surface template to marketer with safe alternatives.
3. Reconcile stuck `pending_send` >15m via worker job logs + Twilio Message GET by sid when present.
