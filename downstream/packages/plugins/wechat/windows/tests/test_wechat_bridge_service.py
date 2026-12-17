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


class ContactsListTests(unittest.TestCase):
    def test_hook4_contacts_exclude_chatrooms(self):
        bridge = object.__new__(service.Hook4Bridge)
        bridge.ready = True
        bridge.contacts = {"wxid_a": "张三", "r1@chatroom": "测试群"}
        self.assertEqual(bridge.contacts_list(), [{"wxid": "wxid_a", "name": "张三"}])

    def test_wcf_contacts_exclude_chatrooms(self):
        class FakeWx:
            def is_login(self):
                return True

            def get_contacts(self):
                return [
                    {"wxid": "wxid_a", "name": "张三"},
                    {"wxid": "wxid_noname", "name": ""},
                    {"wxid": "r1@chatroom", "name": "测试群"},
                ]

        bridge = object.__new__(service.Bridge)
        bridge.wx = FakeWx()
        self.assertEqual(
            bridge.contacts_list(),
            [{"wxid": "wxid_a", "name": "张三"}, {"wxid": "wxid_noname", "name": "wxid_noname"}],
        )


class NonTextContentTests(unittest.TestCase):
    def test_parse_image_xml_md5_and_size(self):
        self.assertEqual(
            service._parse_image_xml('<msg><img md5="abc123" length="12345" /></msg>'),
            {"md5": "abc123", "size": 12345},
        )
        self.assertEqual(service._parse_image_xml('<msg><img size="77"/></msg>'), {"size": 77})
        self.assertEqual(service._parse_image_xml('<msg><img md5="abc"/></msg>'), {"md5": "abc"})
        self.assertIsNone(service._parse_image_xml('<msg><img length="nope"/></msg>'))
        self.assertIsNone(service._parse_image_xml("plain text"))
        self.assertIsNone(service._parse_image_xml(None))

    def test_parse_appmsg_xml_full_fields(self):
        xml = (
            '<msg><appmsg><title>文章 &amp; 标题</title><des><![CDATA[摘 &amp; 要]]></des>'
            '<url>https://example.com/a?x=1&amp;y=2</url><type>5</type>'
            '<img md5="abc123" length="4096" />'
            '<refermsg><title>原话</title><svrid>88</svrid></refermsg></appmsg></msg>'
        )
        appmsg, quote = service._parse_appmsg_xml(xml)
        self.assertEqual(appmsg, {
            "title": "文章 & 标题",
            "des": "摘 & 要",
            "url": "https://example.com/a?x=1&y=2",
            "subtype": 5,
            "image": {"md5": "abc123", "size": 4096},
        })
        self.assertEqual(quote, {"title": "原话", "ref": "88"})

    def test_parse_appmsg_xml_tolerates_empty_and_non_xml(self):
        self.assertEqual(service._parse_appmsg_xml("<msg><appmsg></appmsg></msg>"), ({"title": ""}, None))
        self.assertEqual(service._parse_appmsg_xml("[链接/文件]"), ({}, None))
        self.assertEqual(service._parse_appmsg_xml(None), ({}, None))

    def test_format_appmsg_content_lines_and_placeholder(self):
        xml = (
            '<msg><appmsg><title>标题</title><des>摘要</des>'
            '<url>https://example.com/x</url><type>5</type>'
            '<refermsg><content>被引用的话</content><svrid>42</svrid></refermsg></appmsg></msg>'
        )
        text, extras = service._format_message_content("49", xml)
        self.assertEqual(text, "标题\n摘要\nhttps://example.com/x")
        self.assertEqual(extras["appmsg"], {
            "title": "标题", "des": "摘要", "url": "https://example.com/x", "subtype": 5,
        })
        self.assertEqual(extras["quote"], {"title": "被引用的话", "ref": "42"})
        self.assertEqual(
            service._format_message_content("appmsg", "<msg><appmsg></appmsg></msg>"),
            ("[链接/文件]", {}),
        )
        self.assertEqual(service._format_message_content("49", "[链接/文件]"), ("[链接/文件]", {}))

    def test_format_image_and_other_non_text_placeholders(self):
        self.assertEqual(
            service._format_message_content("3", '<msg><img md5="abc123" length="12345"/></msg>'),
            ("[图片]", {"image": {"md5": "abc123", "size": 12345}}),
        )
        self.assertEqual(service._format_message_content("image", "<img/>"), ("[图片]", {}))
        self.assertEqual(service._format_message_content("34", "<msg><voicemsg/></msg>"), ("[语音]", {}))
        self.assertEqual(service._format_message_content("other", "anything"), ("[其他消息]", {}))

    def test_format_sysmsg_and_text(self):
        xml = '<sysmsg type="revokemsg"><revokemsg><replacemsg><![CDATA["张三" 撤回了一条消息]]></replacemsg></revokemsg></sysmsg>'
        self.assertEqual(service._format_message_content("10000", xml), (xml, {}))
        self.assertEqual(service._format_message_content("sysmsg", ""), ("[系统消息]", {}))
        self.assertEqual(service._format_message_content("text", "你好"), ("你好", {}))
        self.assertEqual(service._format_message_content("1", "你好"), ("你好", {}))


class QuoteSendTests(unittest.TestCase):
    def test_parse_quote_request_normalizes_svrid_and_text(self):
        self.assertEqual(service._parse_quote_request(None), (None, ""))
        self.assertEqual(
            service._parse_quote_request({"svrid": " 42 ", "text": " 原文 "}),
            ({"svrid": "42", "text": "原文"}, ""),
        )
        self.assertEqual(service._parse_quote_request({"svrid": 42}), ({"svrid": "42", "text": ""}, ""))
        self.assertEqual(service._parse_quote_request({"text": "原文"}), ({"svrid": "", "text": "原文"}, ""))

    def test_parse_quote_request_rejects_malformed_payloads(self):
        for value in ("42", [], {}, {"svrid": True}, {"svrid": []}, {"text": 5}, {"svrid": "  "}):
            with self.subTest(value=value):
                quote, error = service._parse_quote_request(value)
                self.assertIsNone(quote)
                self.assertNotEqual(error, "")
        self.assertIn("quote requires", service._parse_quote_request({})[1])

    def test_quote_matches_latest_by_svrid_or_text(self):
        self.assertTrue(service._quote_matches_latest({"svrid": "757283427021768634", "text": ""}, 757283427021768634, "x"))
        self.assertFalse(service._quote_matches_latest({"svrid": "1", "text": ""}, 757283427021768634, "x"))
        self.assertTrue(service._quote_matches_latest({"svrid": "", "text": "真@测试5"}, 1, "真@测试5"))
        self.assertTrue(service._quote_matches_latest({"svrid": "", "text": "真@测试5"}, 1, b"\xe7\x9c\x9f@\xe6\xb5\x8b\xe8\xaf\x955"))
        self.assertFalse(service._quote_matches_latest({"svrid": "", "text": "不存在"}, 1, "真@测试5"))

    def test_group_row_bands_and_quote_menu_row(self):
        rows = list(range(900, 910)) + list(range(920, 930)) + [935, 936]
        self.assertEqual(service._group_row_bands(rows), [(900, 909), (920, 929)])
        bands = [(i * 60, i * 60 + 20) for i in range(11)]
        self.assertEqual(service._quote_menu_row(bands), bands[8])
        self.assertIsNone(service._quote_menu_row(bands[:8]))

    def test_is_quote_reply_for_detects_type_57_and_refermsg_svrid(self):
        xml = (
            '<msg><appmsg><title>引用测试A</title><type>57</type>'
            '<refermsg><content>被引用</content><svrid>757283427021768634</svrid></refermsg>'
            '</appmsg></msg>'
        )
        self.assertTrue(service._is_quote_reply_for(xml, "757283427021768634", "引用测试A"))
        self.assertTrue(service._is_quote_reply_for(xml.encode("utf-8"), "757283427021768634"))
        self.assertFalse(service._is_quote_reply_for(xml, "999", "引用测试A"))
        self.assertFalse(service._is_quote_reply_for(xml, "757283427021768634", "别的文字"))
        plain_appmsg = '<msg><appmsg><title>链接</title><type>5</type></appmsg></msg>'
        self.assertFalse(service._is_quote_reply_for(plain_appmsg, "757283427021768634"))
        self.assertFalse(service._is_quote_reply_for("纯文本", "757283427021768634"))

    def test_send_refuses_quote_combined_with_mentions_and_bad_quote(self):
        bridge = object.__new__(service.Hook4Bridge)
        bridge.kill_switch = False
        bridge.ready = True
        self.assertEqual(
            bridge.send("room@chatroom", "hi", ["wxid_a"], quote={"svrid": "1"}),
            {"ok": False, "error": "quote cannot be combined with atWxids/atNames"},
        )
        self.assertIn("quote requires", bridge.send("room@chatroom", "hi", [], quote={})["error"])


if __name__ == "__main__":
    unittest.main()
