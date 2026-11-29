import hmac
from fastapi import Header, HTTPException, status

from app.config import settings


def get_operator_context(
    x_operator_id: str = Header(default="Duty Operator"),
    x_operator_token: str = Header(default=""),
) -> str:
    """Validate optional operator token for protected operator mutations.

    When OPERATOR_API_TOKEN is empty (local prototype default), runs in clearly
    labelled local development operator mode. When configured, requires a matching
    X-Operator-Token header using constant-time comparison.
    """
    expected = settings.operator_api_token.strip()
    if expected:
        if not hmac.compare_digest(x_operator_token.strip(), expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Valid X-Operator-Token header is required for this operation.",
            )
    cleaned = x_operator_id.strip()[:100]
    return cleaned or "Duty Operator"
