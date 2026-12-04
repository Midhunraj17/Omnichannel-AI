"""Protected observability metrics endpoint."""

from fastapi import APIRouter

from app.services.observability import (
    get_observability_snapshot,
)


router = APIRouter()


@router.get("/observability/metrics")
async def get_metrics():

    return get_observability_snapshot()