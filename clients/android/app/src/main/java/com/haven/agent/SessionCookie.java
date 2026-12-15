package com.haven.agent;

import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class SessionCookie {
    private static final Pattern SESSION = Pattern.compile("(?:^|,\\s*)haven_session=([A-Za-z0-9_-]{43})(?=;|,|$)");

    static String find(Map<String, List<String>> headers) {
        for (Map.Entry<String, List<String>> header : headers.entrySet()) {
            if (!"Set-Cookie".equalsIgnoreCase(header.getKey()) || header.getValue() == null) continue;
            for (String value : header.getValue()) {
                if (value == null) continue;
                Matcher match = SESSION.matcher(value);
                if (match.find()) return "haven_session=" + match.group(1);
            }
        }
        return null;
    }
}
