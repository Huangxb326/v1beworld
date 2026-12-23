"""Read versioned furniture translations for the interior build."""

import json
import math
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path


class InteriorEditError(ValueError):
    pass


@dataclass(frozen=True)
class InteriorEdit:
    expected_position_m: tuple[float, float]
    translation_m: tuple[float, float]


def furniture_id(kind, x, y, width, depth):
    # Keep the reference independent of the order in which furniture is exported.
    signature = f'{kind}:{x:.6f}:{y:.6f}:{width:.6f}:{depth:.6f}'
    return f'{kind}-{sha256(signature.encode()).hexdigest()[:16]}'


def _unique_fields(pairs):
    fields = {}
    for key, value in pairs:
        if key in fields:
            raise InteriorEditError(f'duplicate JSON field {key!r}')
        fields[key] = value
    return fields


def _position(value, field):
    if (not isinstance(value, list) or len(value) != 2
            or any(type(coordinate) not in (int, float) for coordinate in value)):
        raise InteriorEditError(f'{field} must contain two finite numbers in meters')
    try:
        x, y = map(float, value)
    except OverflowError:
        raise InteriorEditError(f'{field} must contain two finite numbers in meters') from None
    if not (math.isfinite(x) and math.isfinite(y)):
        raise InteriorEditError(f'{field} must contain two finite numbers in meters')
    return x, y


def read_edits(path):
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'), object_pairs_hook=_unique_fields)
    except (OSError, ValueError) as error:
        raise InteriorEditError(f'cannot read {path}: {error}') from error
    return validate_edits(data)


def validate_edits(data):
    """Validate a versioned furniture edit from a file or an enclosing scene edit."""
    if (not isinstance(data, dict) or set(data) != {'version', 'edits'}
            or type(data['version']) is not int or data['version'] != 1
            or not isinstance(data['edits'], list)):
        raise InteriorEditError('expected an object with version 1 and an edits array')

    fields = {'building_id', 'furniture_id', 'expected_position_m', 'translation_m'}
    edits_by_building = {}
    for index, item in enumerate(data['edits'], 1):
        if not isinstance(item, dict) or set(item) != fields:
            raise InteriorEditError(f'edit {index} must have ' + ', '.join(sorted(fields)))
        building_id, furniture_id = item['building_id'], item['furniture_id']
        if any(not isinstance(value, str) or not value.strip() for value in (building_id, furniture_id)):
            raise InteriorEditError(f'edit {index} requires a building ID and a furniture ID')
        edits = edits_by_building.setdefault(building_id, {})
        if furniture_id in edits:
            raise InteriorEditError(f'duplicate furniture target {building_id}/{furniture_id}')
        position = _position(item['expected_position_m'], f'edit {index} expected_position_m')
        translation = _position(item['translation_m'], f'edit {index} translation_m')
        edits[furniture_id] = InteriorEdit(position, translation)
    return edits_by_building
