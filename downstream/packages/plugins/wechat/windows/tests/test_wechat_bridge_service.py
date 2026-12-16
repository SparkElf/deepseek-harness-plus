"""Pure parsing and aggregation tests for the Windows bridge service."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import wechat_bridge_service as service  # noqa: E402


def varint(value):
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def field_varint(number, value):
    return varint((number << 3) | 0) + varint(value)


def field_bytes(number, data):
    return varint((number << 3) | 2) + varint(len(data)) + data


def member_entry(wxid, name=""):
    body = field_bytes(1, wxid.encode("utf-8"))
    if name:
        body += field_bytes(2, name.encode("utf-8"))
    return body


class ParseRoomExtTests(unittest.TestCase):
    def test_wechat40_field_1_member_layout(self):
        buffer = (
            field_bytes(1, member_entry("wxid_a", "群昵称甲"))
            + field_bytes(1, member_entry("wxid_b", "群昵称乙"))
            + field_varint(2, 3)
            + field_varint(5, 500)
        )
        self.assertEqual(service._parse_room_ext(buffer), {"群昵称甲": "wxid_a", "群昵称乙": "wxid_b"})

    def test_newer_build_field_2_member_layout(self):
        buffer = field_bytes(2, member_entry("wxid_new", "新群昵称")) + field_bytes(2, member_entry("wxid_other", "另一位"))
        self.assertEqual(service._parse_room_ext(buffer), {"新群昵称": "wxid_new", "另一位": "wxid_other"})

    def test_nested_wrapper_and_unknown_fields_are_tolerated(self):
        inner = field_bytes(1, member_entry("wxid_a", "甲")) + field_varint(3, 1) + field_bytes(1, member_entry("wxid_b", "乙"))
        buffer = field_varint(4, 9) + field_bytes(1, inner)
        self.assertEqual(service._parse_room_ext(buffer), {"甲": "wxid_a", "乙": "wxid_b"})

    def test_wrapper_with_long_child_entries_still_recurses(self):
        long_name = "群昵称" * 30
        inner = field_bytes(1, member_entry("wxid_a", long_name))
        self.assertGreater(len(inner), 0x40)
        buffer = field_bytes(1, inner)
        self.assertEqual(service._parse_room_ext(buffer), {long_name: "wxid_a"})

    def test_truncated_tail_keeps_parsed_members(self):
        buffer = field_bytes(1, member_entry("wxid_a", "甲")) + b"\x0a\x7f" + field_bytes(1, member_entry("wxid_b", "乙"))
        self.assertEqual(service._parse_room_ext(buffer), {"甲": "wxid_a"})

    def test_entries_without_display_name_fall_back_to_member_list(self):
        buffer = field_bytes(1, member_entry("wxid_a")) + field_bytes(1, member_entry("wxid_b", "群里的乙"))
        self.assertEqual(service._parse_room_ext(buffer), {"群里的乙": "wxid_b"})
        entries = service._parse_room_ext_members(buffer)
        self.assertEqual(entries, [("wxid_a", ""), ("wxid_b", "群里的乙")])
        merged = service._merge_room_display({"群里的乙": "wxid_b"}, [
            {"wxid": "wxid_a", "name": "联系人甲"},
            {"wxid": "wxid_b", "name": "联系人乙"},
        ])
        self.assertEqual(merged, {"群里的乙": "wxid_b", "联系人甲": "wxid_a"})

    def test_garbage_and_non_bytes_return_empty(self):
        self.assertEqual(service._parse_room_ext(b""), {})
        self.assertEqual(service._parse_room_ext(b"\xff\xff\xff\xff"), {})
        self.assertEqual(service._parse_room_ext(None), {})
        self.assertEqual(service._parse_room_ext_members("not-bytes"), [])


class AtListTests(unittest.TestCase):
    def test_normalize_maps_all_spellings_and_dedups(self):
        self.assertEqual(
            service._normalize_at_list(["wxid_a", "wxid_a", " @all ", "notify@all", "", None]),
            ["wxid_a", "@all"],
        )

    def test_compose_wcf_at_builds_text_and_tokens(self):
        payload, tokens = service._compose_wcf_at(
            "你好", ["wxid_a", "wxid_b", "@all"], lambda wxid: {"wxid_a": "甲", "wxid_b": "乙"}.get(wxid, ""),
        )
        self.assertEqual(payload, "@甲\u2005@乙\u2005@所有人\u2005你好")
        self.assertEqual(tokens, ["wxid_a", "wxid_b", "notify@all"])

    def test_compose_wcf_at_skips_unresolved_names(self):
        payload, tokens = service._compose_wcf_at("hello", ["wxid_missing", "@all"], lambda _wxid: "")
        self.assertEqual(payload, "@所有人\u2005hello")
        self.assertEqual(tokens, ["notify@all"])

    def test_hook4_room_nickname_handles_at_all(self):
        bridge = object.__new__(service.Hook4Bridge)
        bridge._room_display = {"group@chatroom": {"群昵称": "wxid_member"}}
        bridge.contacts = {"wxid_member": "联系人名", "wxid_other": "另一个"}
        self.assertEqual(bridge._room_nickname("group@chatroom", "@all"), "所有人")
        self.assertEqual(bridge._room_nickname("group@chatroom", "wxid_member"), "群昵称")
        self.assertEqual(bridge._room_nickname("group@chatroom", "wxid_other"), "另一个")
        self.assertEqual(bridge._room_nickname("group@chatroom", "@all", {"@all": "覆盖"}), "覆盖")


class HealthPayloadTests(unittest.TestCase):
    def status(self, **overrides):
        base = {
            "service": "wechat-bridge", "mode": "wcf", "wechatVersion": "3.9.12.51", "wcfVersion": "39.5.2",
            "loggedIn": True, "wxid": "wxid_bot", "nickname": "牺牲号", "killSwitch": False,
        }
        base.update(overrides)
        return base

    def test_health_aggregates_service_login_and_events_state(self):
        health = service._health_payload(
            self.status(), watcher_alive=True, receiving=True, last_poll_at=12.0, last_event_at=11.0,
            queued=2, seq=7, started_at=1.0,
        )
        self.assertTrue(health["ok"])
        self.assertEqual(health["service"], "wechat-bridge")
        self.assertEqual(health["mode"], "wcf")
        self.assertEqual(health["wechat"], {"version": "3.9.12.51", "wcfVersion": "39.5.2"})
        self.assertEqual(health["login"], {"loggedIn": True, "wxid": "wxid_bot", "nickname": "牺牲号"})
        self.assertEqual(health["events"], {
            "watcherAlive": True, "receiving": True, "lastPollAt": 12.0, "lastEventAt": 11.0,
            "queued": 2, "seq": 7, "error": "",
        })

    def test_health_not_ok_on_kill_logout_poll_error_or_dead_watcher(self):
        cases = [
            (self.status(killSwitch=True), True, ""),
            (self.status(loggedIn=False), True, ""),
            (self.status(error="sdk init failed"), True, ""),
            (self.status(), False, ""),
            (self.status(), True, "poll failed"),
        ]
        for status, watcher_alive, poll_error in cases:
            with self.subTest(status=status, watcher_alive=watcher_alive, poll_error=poll_error):
                health = service._health_payload(
                    status, watcher_alive=watcher_alive, receiving=False, last_poll_at=None,
                    last_event_at=None, queued=0, seq=0, started_at=0.0, poll_error=poll_error,
                )
                self.assertFalse(health["ok"])


if __name__ == "__main__":
    unittest.main()
