from __future__ import annotations

import json
import math
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SAME_STATION_MIN_WAIT = 60     # 1 hour
SAME_STATION_MAX_WAIT = 480    # 8 hours default window
SAME_CITY_MIN_WAIT = 120       # 2 hours minimum for cross-station transfer
SAME_CITY_MAX_WAIT = 240       # 4 hours default window

SUPERFAST_TYPES = {"SUF", "RAJ", "SHT", "DRNT", "VNDB", "VNDS", "TEJ", "JSH", "GBR"}
LOCAL_TYPES = {"SUB", "MEMU", "DMU", "EMU", "PAS", "VNDM"}


def train_category(train_type: str) -> str:
    t = (train_type or "").upper()
    if t in SUPERFAST_TYPES:
        return "Superfast"
    if t in LOCAL_TYPES:
        return "MEMU / Local"
    return "Express"


def format_hhmm(abs_min: Optional[int]) -> str:
    if abs_min is None:
        return "--:--"
    m = abs_min % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def mask_to_days(runs_mask: int) -> List[bool]:
    # Index 0=Mon .. 6=Sun
    return [bool(runs_mask & (1 << i)) for i in range(7)]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def train_runs_on_day(runs_mask: int, dep_min: int, base_weekday: int, day_idx: int) -> bool:
    dep_weekday = (base_weekday + day_idx) % 7
    dep_day_offset = dep_min // 1440
    origin_weekday = (dep_weekday - dep_day_offset) % 7
    return bool(runs_mask & (1 << origin_weekday))


def next_valid_departure(
    runs_mask: int,
    dep_min: int,
    base_weekday: int,
    earliest_abs: int,
    latest_abs: int,
) -> Optional[int]:
    if earliest_abs > latest_abs:
        return None
    clock = dep_min % 1440
    d_start = earliest_abs // 1440
    d_end = latest_abs // 1440
    for d in range(d_start, d_end + 1):
        cand = d * 1440 + clock
        if earliest_abs <= cand <= latest_abs and train_runs_on_day(
            runs_mask, dep_min, base_weekday, d
        ):
            return cand
    return None


class RailRouter:
    def __init__(self, db_path: Path, hubs_path: Path):
        self.db_path = db_path
        self.hubs_path = hubs_path
        self.stations: Dict[str, str] = {}
        self.station_coords: Dict[str, Tuple[Optional[float], Optional[float]]] = {}
        # train_no -> (name, train_type, runs_mask, classes_list)
        self.trains: Dict[str, Tuple[str, str, int, List[str]]] = {}
        # train_no -> list of (station_code, arr_min, dep_min, day_offset, distance_km)
        self.train_stops: Dict[
            str, List[Tuple[str, Optional[int], Optional[int], int, int]]
        ] = {}
        self.station_trains: Dict[str, List[Tuple[str, int]]] = {}
        self.station_to_hub: Dict[str, str] = {}
        self.hub_to_stations: Dict[str, List[str]] = {}
        self._load()

    def _load(self) -> None:
        if self.hubs_path.exists():
            raw_hubs = json.loads(self.hubs_path.read_text(encoding="utf-8"))
            for hub, codes in raw_hubs.items():
                upper_codes = [c.upper() for c in codes]
                self.hub_to_stations[hub] = upper_codes
                for c in upper_codes:
                    self.station_to_hub[c] = hub

        conn = sqlite3.connect(f"file:{self.db_path}?mode=ro", uri=True)
        try:
            cur = conn.cursor()
            for code, name, lat, lng in cur.execute(
                "SELECT code, name, lat, lng FROM stations"
            ):
                u_code = code.upper()
                self.stations[u_code] = name
                self.station_coords[u_code] = (lat, lng)

            train_cols = {c[1] for c in cur.execute("PRAGMA table_info(trains)")}
            if "classes" in train_cols:
                rows = cur.execute(
                    "SELECT train_no, name, train_type, runs_mask, classes FROM trains"
                )
            else:
                rows = (
                    (r[0], r[1], r[2], r[3], None)
                    for r in cur.execute(
                        "SELECT train_no, name, train_type, runs_mask FROM trains"
                    )
                )

            for train_no, name, train_type, runs_mask, classes_str in rows:
                cls_list = [c.strip() for c in (classes_str or "").split(",") if c.strip()]
                if not cls_list:
                    cls_list = ["GN"] if train_category(train_type or "") == "MEMU / Local" else ["SL", "3A"]
                self.trains[train_no] = (name, train_type or "", int(runs_mask), cls_list)

            for train_no, station_code, arr_min, dep_min, day_offset, dist_km in cur.execute(
                "SELECT train_no, station_code, arr_min, dep_min, day_offset, distance_km "
                "FROM stops ORDER BY train_no, seq"
            ):
                u_st = station_code.upper()
                stops_list = self.train_stops.setdefault(train_no, [])
                idx = len(stops_list)
                stops_list.append(
                    (u_st, arr_min, dep_min, int(day_offset or 0), int(dist_km or 0))
                )
                self.station_trains.setdefault(u_st, []).append((train_no, idx))
        finally:
            conn.close()

    # ---------- Search & Geo Helpers ----------

    def search_stations(self, query: str, limit: int = 15) -> List[dict]:
        q = query.strip().upper()
        if len(q) < 2:
            return []
        exact, prefix_code, prefix_name, contains = [], [], [], []
        for code, name in self.stations.items():
            name_u = name.upper()
            lat, lng = self.station_coords.get(code, (None, None))
            item = {
                "code": code,
                "name": name,
                "lat": lat,
                "lng": lng,
                "train_count": len(self.station_trains.get(code, ())),
            }
            if code == q:
                exact.append(item)
            elif code.startswith(q):
                prefix_code.append(item)
            elif name_u.startswith(q):
                prefix_name.append(item)
            elif q in code or q in name_u:
                contains.append(item)

        prefix_code.sort(key=lambda x: -x["train_count"])
        prefix_name.sort(key=lambda x: -x["train_count"])
        contains.sort(key=lambda x: -x["train_count"])
        return (exact + prefix_code + prefix_name + contains)[:limit]

    def nearest_stations(self, lat: float, lng: float, limit: int = 5) -> List[dict]:
        scored = []
        for code, (s_lat, s_lng) in self.station_coords.items():
            if s_lat is None or s_lng is None:
                continue
            d = haversine_km(lat, lng, s_lat, s_lng)
            scored.append((d, code, s_lat, s_lng))
        scored.sort(key=lambda x: x[0])
        return [
            {
                "code": code,
                "name": self.stations.get(code, code),
                "lat": s_lat,
                "lng": s_lng,
                "air_distance_km": round(d, 2),
            }
            for d, code, s_lat, s_lng in scored[:limit]
        ]

    def search_trains(self, query: str, limit: int = 15) -> List[dict]:
        q = query.strip().upper()
        if len(q) < 2:
            return []
        exact, prefix_no, prefix_name, contains = [], [], [], []
        for t_no, (name, t_type, runs_mask, classes) in self.trains.items():
            name_u = name.upper()
            stops = self.train_stops.get(t_no) or []
            src = stops[0][0] if stops else ""
            dst = stops[-1][0] if stops else ""
            item = {
                "train_no": t_no,
                "train_name": name,
                "train_type": t_type,
                "category": train_category(t_type),
                "classes": classes,
                "runs_days": mask_to_days(runs_mask),
                "source_code": src,
                "source_name": self.stations.get(src, src),
                "dest_code": dst,
                "dest_name": self.stations.get(dst, dst),
            }
            if t_no == q:
                exact.append(item)
            elif t_no.startswith(q):
                prefix_no.append(item)
            elif name_u.startswith(q):
                prefix_name.append(item)
            elif q in t_no or q in name_u:
                contains.append(item)
        return (exact + prefix_no + prefix_name + contains)[:limit]

    def get_train_schedule(self, train_no: str) -> Optional[dict]:
        t_no = train_no.strip()
        if t_no not in self.trains:
            return None
        name, t_type, runs_mask, classes = self.trains[t_no]
        stops = self.train_stops.get(t_no) or []
        out_stops = []
        for idx, (st_code, arr_min, dep_min, day_offset, dist_km) in enumerate(stops, start=1):
            halt = 0
            if arr_min is not None and dep_min is not None and dep_min >= arr_min:
                halt = dep_min - arr_min
            lat, lng = self.station_coords.get(st_code, (None, None))
            out_stops.append(
                {
                    "seq": idx,
                    "code": st_code,
                    "name": self.stations.get(st_code, st_code),
                    "arr_time": "SRC" if idx == 1 else format_hhmm(arr_min),
                    "dep_time": "DST" if idx == len(stops) else format_hhmm(dep_min),
                    "arr_min": arr_min,
                    "dep_min": dep_min,
                    "halt_min": halt,
                    "day": day_offset + 1,
                    "day_offset": day_offset,
                    "distance_km": dist_km,
                    "lat": lat,
                    "lng": lng,
                }
            )
        total_dur = 0
        if stops and stops[0][2] is not None and stops[-1][1] is not None:
            total_dur = max(0, stops[-1][1] - stops[0][2])
        return {
            "train_no": t_no,
            "train_name": name,
            "train_type": t_type,
            "category": train_category(t_type),
            "classes": classes,
            "runs_mask": runs_mask,
            "runs_days": mask_to_days(runs_mask),
            "source_code": out_stops[0]["code"] if out_stops else "",
            "source_name": out_stops[0]["name"] if out_stops else "",
            "dest_code": out_stops[-1]["code"] if out_stops else "",
            "dest_name": out_stops[-1]["name"] if out_stops else "",
            "total_duration_min": total_dur,
            "total_distance_km": out_stops[-1]["distance_km"] if out_stops else 0,
            "stops": out_stops,
        }

    def get_station_schedule(
        self, station_code: str, date_str: Optional[str] = None
    ) -> List[dict]:
        code = station_code.strip().upper()
        base_weekday = (
            datetime.strptime(date_str, "%Y-%m-%d").weekday() if date_str else None
        )
        results = []
        for t_no, idx in self.station_trains.get(code, []):
            stops = self.train_stops.get(t_no) or []
            if not stops:
                continue
            _, arr_min, dep_min, day_offset, _ = stops[idx]
            ref_min = dep_min if dep_min is not None else arr_min
            if ref_min is None:
                continue
            name, t_type, runs_mask, classes = self.trains[t_no]
            if base_weekday is not None and not train_runs_on_day(
                runs_mask, ref_min, base_weekday, 0
            ):
                continue
            halt = (
                dep_min - arr_min
                if (arr_min is not None and dep_min is not None and dep_min >= arr_min)
                else 0
            )
            src_code = stops[0][0]
            dst_code = stops[-1][0]
            results.append(
                {
                    "train_no": t_no,
                    "train_name": name,
                    "train_type": t_type,
                    "category": train_category(t_type),
                    "classes": classes,
                    "runs_days": mask_to_days(runs_mask),
                    "source_code": src_code,
                    "source_name": self.stations.get(src_code, src_code),
                    "dest_code": dst_code,
                    "dest_name": self.stations.get(dst_code, dst_code),
                    "arr_time": "SRC" if idx == 0 else format_hhmm(arr_min),
                    "dep_time": "DST" if idx == len(stops) - 1 else format_hhmm(dep_min),
                    "halt_min": halt,
                    "sort_clock": ref_min % 1440,
                }
            )
        results.sort(key=lambda x: x["sort_clock"])
        return results

    def get_stop_day_offset(self, train_no: str, station_code: str) -> int:
        stops = self.train_stops.get(train_no.strip()) or []
        target = station_code.strip().upper()
        for st_code, _, _, day_offset, _ in stops:
            if st_code == target:
                return day_offset
        return 0

    # ---------- Routing Internals ----------

    def _same_city_siblings(self, station_code: str) -> List[str]:
        hub = self.station_to_hub.get(station_code)
        if not hub:
            return []
        return [c for c in self.hub_to_stations.get(hub, []) if c != station_code]

    def _build_leg_dict(
        self,
        train_no: str,
        idx_from: int,
        idx_to: int,
        dep_abs: int,
        arr_abs: int,
        transfer_type: Optional[str] = None,
        wait_min: Optional[int] = None,
    ) -> dict:
        name, train_type, runs_mask, classes = self.trains[train_no]
        stops = self.train_stops[train_no]
        from_code = stops[idx_from][0]
        to_code = stops[idx_to][0]
        dist_from = stops[idx_from][4]
        dist_to = stops[idx_to][4]
        leg = {
            "train_no": train_no,
            "train_name": name,
            "train_type": train_type,
            "category": train_category(train_type),
            "classes": classes,
            "runs_days": mask_to_days(runs_mask),
            "from_code": from_code,
            "from_name": self.stations.get(from_code, from_code),
            "to_code": to_code,
            "to_name": self.stations.get(to_code, to_code),
            "dep_time": format_hhmm(dep_abs),
            "arr_time": format_hhmm(arr_abs),
            "dep_day": dep_abs // 1440,
            "arr_day": arr_abs // 1440,
            "duration_min": arr_abs - dep_abs,
            "distance_km": max(0, dist_to - dist_from),
            "intermediate_stops": max(0, idx_to - idx_from - 1),
        }
        if transfer_type is not None:
            leg["transfer_type"] = transfer_type
            leg["wait_min"] = wait_min
        return leg

    def find_direct_trains(
        self, from_code: str, to_code: str, date_str: Optional[str] = None
    ) -> List[dict]:
        from_code = from_code.upper()
        to_code = to_code.upper()
        base_weekday = (
            datetime.strptime(date_str, "%Y-%m-%d").weekday() if date_str else None
        )

        results: List[Tuple[int, dict]] = []
        for train_no, idx_from in self.station_trains.get(from_code, []):
            stops = self.train_stops.get(train_no)
            if not stops:
                continue
            _, _, dep_min, _, _ = stops[idx_from]
            if dep_min is None:
                continue

            _, _, runs_mask, _ = self.trains[train_no]
            if base_weekday is not None:
                dep_abs = next_valid_departure(runs_mask, dep_min, base_weekday, 0, 1439)
                if dep_abs is None:
                    continue
            else:
                dep_abs = dep_min % 1440

            for idx_to in range(idx_from + 1, len(stops)):
                st_code, arr_min, _, _, _ = stops[idx_to]
                if st_code == to_code and arr_min is not None and arr_min > dep_min:
                    arr_abs = dep_abs + (arr_min - dep_min)
                    results.append(
                        (
                            dep_abs,
                            self._build_leg_dict(
                                train_no, idx_from, idx_to, dep_abs, arr_abs
                            ),
                        )
                    )
                    break

        results.sort(key=lambda item: item[0])
        return [item[1] for item in results]

    def _window_for_halt(self, min_halt_min: int, is_same_city: bool) -> Tuple[int, int]:
        if is_same_city:
            min_w = max(min_halt_min, SAME_CITY_MIN_WAIT)
            max_w = max(min_w + 180, SAME_CITY_MAX_WAIT)
        else:
            min_w = max(min_halt_min, SAME_STATION_MIN_WAIT)
            max_w = max(min_w + 480, SAME_STATION_MAX_WAIT)
        return min_w, max_w

    def _allowed_targets(
        self, station_code: str, min_halt_min: int, allow_same_city: bool
    ) -> List[Tuple[str, str, int, int]]:
        min_w, max_w = self._window_for_halt(min_halt_min, False)
        targets = [(station_code, "same_station", min_w, max_w)]
        if allow_same_city:
            c_min, c_max = self._window_for_halt(min_halt_min, True)
            for sib in self._same_city_siblings(station_code):
                targets.append((sib, "same_city", c_min, c_max))
        return targets

    def _build_backward_to(
        self, to_code: str, disallow: set, via_filter: Optional[set] = None
    ) -> Dict[str, List[Tuple[str, int, int, int, int]]]:
        # mid_code -> [(train_no, idx_mid, idx_to, dep_min_mid, dur)]
        backward: Dict[str, List[Tuple[str, int, int, int, int]]] = {}
        for t_no, idx_to in self.station_trains.get(to_code, []):
            stops = self.train_stops[t_no]
            _, arr_to, _, _, _ = stops[idx_to]
            if arr_to is None:
                continue
            for idx_mid in range(0, idx_to):
                mid_code, _, dep_mid, _, _ = stops[idx_mid]
                if mid_code in disallow or dep_mid is None or arr_to <= dep_mid:
                    continue
                if via_filter and mid_code not in via_filter:
                    continue
                backward.setdefault(mid_code, []).append(
                    (t_no, idx_mid, idx_to, dep_mid, arr_to - dep_mid)
                )
        return backward

    def _expand_first_leg(
        self,
        from_code: str,
        to_code: str,
        base_weekday: int,
        via_filter: Optional[set] = None,
    ) -> Dict[str, List[Tuple[str, int, int, int, int]]]:
        # mid_code -> [(train_no, idx_from, idx_mid, dep1, arr1)]
        forward: Dict[str, List[Tuple[str, int, int, int, int]]] = {}
        for t_no, idx_from in self.station_trains.get(from_code, []):
            stops = self.train_stops[t_no]
            _, _, dep_min, _, _ = stops[idx_from]
            if dep_min is None:
                continue
            _, _, runs_mask, _ = self.trains[t_no]
            dep1 = next_valid_departure(runs_mask, dep_min, base_weekday, 0, 1439)
            if dep1 is None:
                continue
            for idx_mid in range(idx_from + 1, len(stops)):
                mid_code, arr_min, _, _, _ = stops[idx_mid]
                if mid_code == to_code or arr_min is None or arr_min <= dep_min:
                    continue
                if via_filter and mid_code not in via_filter:
                    continue
                arr1 = dep1 + (arr_min - dep_min)
                forward.setdefault(mid_code, []).append(
                    (t_no, idx_from, idx_mid, dep1, arr1)
                )
        return forward

    def _via_set(self, code: Optional[str], allow_same_city: bool) -> Optional[set]:
        if not code:
            return None
        c = code.strip().upper()
        if not c:
            return None
        s = {c}
        if allow_same_city:
            s.update(self._same_city_siblings(c))
        return s

    def _find_one_break(
        self,
        from_code: str,
        to_code: str,
        base_weekday: int,
        via1: Optional[str],
        min_halt1: int,
        allow_same_city: bool,
    ) -> List[dict]:
        v1_set = self._via_set(via1, allow_same_city)
        forward = self._expand_first_leg(from_code, to_code, base_weekday, v1_set)
        backward = self._build_backward_to(to_code, {from_code}, v1_set)

        candidates: List[dict] = []
        for mid_code, leg1_list in forward.items():
            leg1_list.sort(key=lambda x: x[4])
            trimmed = leg1_list[:15]
            for board_code, xfer_type, min_w, max_w in self._allowed_targets(
                mid_code, min_halt1, allow_same_city
            ):
                leg2_list = backward.get(board_code)
                if not leg2_list:
                    continue
                for t1, i_from1, i_mid1, dep1, arr1 in trimmed:
                    for t2, i_mid2, i_to2, dep_min2, dur2 in leg2_list:
                        if t2 == t1:
                            continue
                        _, _, runs_mask2, _ = self.trains[t2]
                        dep2 = next_valid_departure(
                            runs_mask2, dep_min2, base_weekday, arr1 + min_w, arr1 + max_w
                        )
                        if dep2 is None:
                            continue
                        arr2 = dep2 + dur2
                        candidates.append(
                            {
                                "breaks": 1,
                                "has_same_city": xfer_type == "same_city",
                                "total_minutes": arr2 - dep1,
                                "legs": [
                                    self._build_leg_dict(t1, i_from1, i_mid1, dep1, arr1),
                                    self._build_leg_dict(
                                        t2,
                                        i_mid2,
                                        i_to2,
                                        dep2,
                                        arr2,
                                        transfer_type=xfer_type,
                                        wait_min=dep2 - arr1,
                                    ),
                                ],
                            }
                        )
        return candidates

    def _find_multi_break(
        self,
        from_code: str,
        to_code: str,
        base_weekday: int,
        num_breaks: int,
        vias: List[Optional[str]],
        min_halts: List[int],
        allow_same_city: bool,
    ) -> List[dict]:
        # Meet-in-the-middle beam search for exact 2 or 3 breaks
        v0_set = self._via_set(vias[0] if len(vias) > 0 else None, allow_same_city)
        v_last_set = self._via_set(
            vias[num_breaks - 1] if len(vias) >= num_breaks else None, allow_same_city
        )

        forward = self._expand_first_leg(from_code, to_code, base_weekday, v0_set)
        backward = self._build_backward_to(to_code, {from_code}, v_last_set)
        if not forward or not backward:
            return []

        # Layer 1 states: list of (curr_station, arr_abs, legs_tuple, used_trains, used_stations, has_same_city)
        # Keep top stations by hub connectivity + earliest arrival when unconstrained
        ranked_mids = sorted(
            forward.keys(),
            key=lambda st: (
                -len(self.station_trains.get(st, ())),
                min(x[4] for x in forward[st]),
            ),
        )
        if not v0_set:
            ranked_mids = ranked_mids[:45]

        states = []
        for mid in ranked_mids:
            leg1s = sorted(forward[mid], key=lambda x: x[4])[:3]
            for t1, i_f, i_m, dep1, arr1 in leg1s:
                states.append(
                    (
                        mid,
                        arr1,
                        ((t1, i_f, i_m, dep1, arr1, None, None),),
                        {t1},
                        {from_code, mid},
                        False,
                    )
                )

        # Intermediate hops: hop_idx = 1 .. num_breaks - 1 (connects via[hop_idx-1] -> via[hop_idx])
        for hop_idx in range(1, num_breaks):
            min_halt = min_halts[hop_idx - 1] if hop_idx - 1 < len(min_halts) else 60
            is_penultimate = hop_idx == num_breaks - 1
            next_via_set = (
                v_last_set
                if is_penultimate
                else self._via_set(
                    vias[hop_idx] if hop_idx < len(vias) else None, allow_same_city
                )
            )

            next_by_station: Dict[str, List[tuple]] = {}
            for curr_st, curr_arr, legs, used_t, used_st, has_city in states:
                for board_code, xfer_type, min_w, max_w in self._allowed_targets(
                    curr_st, min_halt, allow_same_city
                ):
                    for t_no, idx_b in self.station_trains.get(board_code, []):
                        if t_no in used_t:
                            continue
                        stops = self.train_stops[t_no]
                        _, _, dep_min, _, _ = stops[idx_b]
                        if dep_min is None:
                            continue
                        _, _, runs_mask, _ = self.trains[t_no]
                        dep_abs = next_valid_departure(
                            runs_mask, dep_min, base_weekday, curr_arr + min_w, curr_arr + max_w
                        )
                        if dep_abs is None:
                            continue
                        wait_m = dep_abs - curr_arr
                        for idx_n in range(idx_b + 1, len(stops)):
                            nxt_st, arr_min, _, _, _ = stops[idx_n]
                            if (
                                nxt_st == to_code
                                or nxt_st in used_st
                                or arr_min is None
                                or arr_min <= dep_min
                            ):
                                continue
                            if is_penultimate:
                                # Must land on a station that can board a backward train
                                can_meet = nxt_st in backward or (
                                    allow_same_city
                                    and any(s in backward for s in self._same_city_siblings(nxt_st))
                                )
                                if not can_meet:
                                    continue
                            if next_via_set and nxt_st not in next_via_set:
                                continue

                            arr_abs = dep_abs + (arr_min - dep_min)
                            new_state = (
                                nxt_st,
                                arr_abs,
                                legs + ((t_no, idx_b, idx_n, dep_abs, arr_abs, xfer_type, wait_m),),
                                used_t | {t_no},
                                used_st | {board_code, nxt_st},
                                has_city or (xfer_type == "same_city"),
                            )
                            bucket = next_by_station.setdefault(nxt_st, [])
                            bucket.append(new_state)

            if not next_by_station:
                return []

            # Beam prune to keep search fast on 8GB machines
            pruned_stations = sorted(
                next_by_station.keys(),
                key=lambda st: (
                    -len(self.station_trains.get(st, ())),
                    min(s[1] for s in next_by_station[st]),
                ),
            )[:55]

            states = []
            for st in pruned_stations:
                items = sorted(next_by_station[st], key=lambda s: s[1] - s[2][0][3])[:3]
                states.extend(items)

        # Final leg: connect states to backward[board_code]
        last_min_halt = (
            min_halts[num_breaks - 1] if len(min_halts) >= num_breaks else 60
        )
        candidates: List[dict] = []
        for curr_st, curr_arr, legs, used_t, _, has_city in states:
            for board_code, xfer_type, min_w, max_w in self._allowed_targets(
                curr_st, last_min_halt, allow_same_city
            ):
                for t_last, i_m, i_to, dep_min_l, dur_l in backward.get(board_code, []):
                    if t_last in used_t:
                        continue
                    _, _, runs_mask_l, _ = self.trains[t_last]
                    dep_l = next_valid_departure(
                        runs_mask_l, dep_min_l, base_weekday, curr_arr + min_w, curr_arr + max_w
                    )
                    if dep_l is None:
                        continue
                    arr_l = dep_l + dur_l
                    first_dep = legs[0][3]
                    full_legs = [
                        self._build_leg_dict(t, i_f, i_t, d, a, xf, w)
                        for (t, i_f, i_t, d, a, xf, w) in legs
                    ]
                    full_legs.append(
                        self._build_leg_dict(
                            t_last,
                            i_m,
                            i_to,
                            dep_l,
                            arr_l,
                            transfer_type=xfer_type,
                            wait_min=dep_l - curr_arr,
                        )
                    )
                    candidates.append(
                        {
                            "breaks": num_breaks,
                            "has_same_city": has_city or (xfer_type == "same_city"),
                            "total_minutes": arr_l - first_dep,
                            "legs": full_legs,
                        }
                    )
        return candidates

    def plan_routes(
        self,
        from_code: str,
        to_code: str,
        date_str: str,
        breaks: int = 0,
        vias: Optional[List[Optional[str]]] = None,
        min_halts_hours: Optional[List[int]] = None,
        limit: int = 25,
    ) -> List[dict]:
        from_code = from_code.upper()
        to_code = to_code.upper()
        base_weekday = datetime.strptime(date_str, "%Y-%m-%d").weekday()

        if breaks == 0:
            direct = self.find_direct_trains(from_code, to_code, date_str)
            routes = [
                {
                    "breaks": 0,
                    "has_same_city": False,
                    "total_minutes": leg["duration_min"],
                    "legs": [leg],
                }
                for leg in direct
            ]
            return routes[:limit]

        v_list = vias or []
        halt_mins = [
            max(1, min(48, int(h))) * 60
            for h in (min_halts_hours or [1] * breaks)
        ]
        while len(halt_mins) < breaks:
            halt_mins.append(60)

        if breaks == 1:
            via1 = v_list[0] if v_list else None
            routes = self._find_one_break(
                from_code, to_code, base_weekday, via1, halt_mins[0], allow_same_city=False
            )
            if not routes:
                routes = self._find_one_break(
                    from_code, to_code, base_weekday, via1, halt_mins[0], allow_same_city=True
                )
        else:
            routes = self._find_multi_break(
                from_code, to_code, base_weekday, breaks, v_list, halt_mins, allow_same_city=False
            )
            if not routes:
                routes = self._find_multi_break(
                    from_code, to_code, base_weekday, breaks, v_list, halt_mins, allow_same_city=True
                )

        seen = set()
        unique: List[dict] = []
        for r in routes:
            sig = tuple(
                (l["train_no"], l["from_code"], l["to_code"], l["dep_time"])
                for l in r["legs"]
            )
            if sig not in seen:
                seen.add(sig)
                unique.append(r)

        unique.sort(key=lambda r: (r["has_same_city"], r["total_minutes"], r["legs"][0]["dep_time"]))
        return unique[:limit]