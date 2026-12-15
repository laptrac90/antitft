package com.haven.agent;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.List;

public class SessionCookieTest {
    private static void expect(String expected, Map<String, List<String>> headers) {
        String actual = SessionCookie.find(headers);
        if (!java.util.Objects.equals(expected, actual)) throw new AssertionError("Unexpected session cookie: " + actual);
    }

    public static void main(String[] args) {
        String token = "a".repeat(43);
        String session = "haven_session=" + token;
        Map<String, List<String>> headers = new LinkedHashMap<>();
        headers.put(null, Collections.singletonList("HTTP/1.1 200 OK"));
        headers.put("set-cookie", Arrays.asList("__cf_bm=other; Path=/", session + "; HttpOnly; Secure"));
        expect(session, headers);
        headers.put("set-cookie", Arrays.asList(session + "; HttpOnly", "__cf_bm=other; Path=/"));
        expect(session, headers);
        headers.put("set-cookie", Collections.singletonList("__cf_bm=other; Expires=Wed, 21 Oct 2030 07:28:00 GMT, " + session + "; Secure"));
        expect(session, headers);
        headers.put("set-cookie", Arrays.asList("other=" + session, "haven_session=short; Path=/", "haven_session=" + token + "extra; Path=/"));
        expect(null, headers);
    }
}
