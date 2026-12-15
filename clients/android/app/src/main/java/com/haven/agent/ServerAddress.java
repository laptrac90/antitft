package com.haven.agent;

import java.net.URI;
import java.util.Locale;

final class ServerAddress {
    final String origin;
    final String base;
    private ServerAddress(String origin, String base) { this.origin = origin; this.base = base; }
    static ServerAddress parse(String input) throws Exception {
        String text = input.trim();
        if (text.matches("[a-z0-9]{20}")) text = "https://" + text + ".supabase.co";
        URI uri = new URI(text);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null || !(uri.getPath().isEmpty() || "/".equals(uri.getPath()))) throw new IllegalArgumentException("Enter an HTTPS server origin or Supabase project reference.");
        String origin = "https://" + uri.getRawAuthority();
        boolean supabase = uri.getHost().toLowerCase(Locale.ROOT).matches("[a-z0-9]{20}\\.supabase\\.co") && (uri.getPort() == -1 || uri.getPort() == 443);
        return new ServerAddress(origin, origin + (supabase ? "/functions/v1/haven" : ""));
    }
}
