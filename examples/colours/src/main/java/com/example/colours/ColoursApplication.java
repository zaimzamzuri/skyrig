package com.example.colours;

import java.util.List;
import java.util.stream.IntStream;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** An API for designers: GET /api/ff7a1a gives nine shades, and says which text can be read on each. Java with Spring Boot, no database. */
@SpringBootApplication
@RestController
public class ColoursApplication {
    record Shade(String hex, String text, double contrast) {}
    record Palette(String base, List<Shade> shades) {}

    public static void main(String[] args) { SpringApplication.run(ColoursApplication.class, args); }

    @GetMapping("/api/{hex}")
    Palette palette(@PathVariable String hex) {
        if (!hex.matches("[0-9a-fA-F]{6}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give six signs, like ff7a1a.");
        int[] c = IntStream.of(0, 2, 4).map(i -> Integer.parseInt(hex.substring(i, i + 2), 16)).toArray();
        return new Palette("#" + hex.toLowerCase(), IntStream.rangeClosed(1, 9).mapToObj(n -> shade(c, n)).toList());
    }

    /** 5 is the colour itself. Below it goes to white, above it to black. */
    private static Shade shade(int[] c, int n) {
        double part = Math.abs(n - 5) / 4.6; int end = n < 5 ? 255 : 0;
        int[] x = IntStream.of(c).map(v -> (int) Math.round(v + (end - v) * part)).toArray();
        double light = 0.2126 * linear(x[0]) + 0.7152 * linear(x[1]) + 0.0722 * linear(x[2]);
        double white = 1.05 / (light + 0.05), black = (light + 0.05) / 0.05;
        return new Shade(String.format("#%02x%02x%02x", x[0], x[1], x[2]), white > black ? "#ffffff" : "#000000", Math.round(Math.max(white, black) * 10) / 10.0);
    }

    private static double linear(int v) { double s = v / 255.0; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }
}
