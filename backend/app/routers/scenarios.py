from __future__ import annotations

from fastapi import APIRouter

from ..models.analysis import Scenario
from ..models.common import ErrorResponse, ItemList
from ..services.scenarios import get_scenario, list_scenarios

router = APIRouter(prefix="/api/scenarios", tags=["scenarios"])


@router.get("", response_model=ItemList[Scenario], summary="Experiment presets (illustrative workloads)")
async def scenarios() -> ItemList[Scenario]:
    items = list_scenarios()
    return ItemList[Scenario](items=items, total=len(items))


@router.get("/{scenario_id}", response_model=Scenario, responses={404: {"model": ErrorResponse}},
            summary="One preset")
async def scenario(scenario_id: str) -> Scenario:
    return get_scenario(scenario_id)
