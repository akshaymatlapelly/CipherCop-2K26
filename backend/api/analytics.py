from typing import Any, Dict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database.session import get_db
from services.analytics_service import (
    get_analytics_overview,
    get_crowd_analytics,
    get_incident_analytics,
    get_vehicle_analytics,
)

router = APIRouter(prefix="/analytics", tags=["Incident & Detection Analytics"])


@router.get("/overview")
def read_analytics_overview(db: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_analytics_overview(db)


@router.get("/crowd")
def read_crowd_analytics(db: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_crowd_analytics(db)


@router.get("/vehicles")
def read_vehicle_analytics(db: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_vehicle_analytics(db)


@router.get("/incidents")
def read_incident_analytics(db: Session = Depends(get_db)) -> Dict[str, Any]:
    return get_incident_analytics(db)
