// Short links with a counter. Go, and PostgreSQL from DATABASE_URL.
package main

import (
	"crypto/rand"
	"database/sql"
	_ "embed"
	"html/template"
	"log"
	"net/http"
	"net/url"
	"os"

	_ "github.com/lib/pq"
)

//go:embed page.html
var page string

type link struct {
	Code, Target string
	Clicks, Wide int
}

func main() {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS links (code text PRIMARY KEY, target text NOT NULL, clicks int NOT NULL DEFAULT 0, made timestamptz NOT NULL DEFAULT now())`); err != nil {
		log.Fatal(err)
	}
	t := template.Must(template.New("page").Parse(page))
	http.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		rows, err := db.Query(`SELECT code, target, clicks FROM links ORDER BY clicks DESC, made DESC LIMIT 6`)
		if err != nil {
			http.Error(w, "The database does not answer.", 503)
			return
		}
		defer rows.Close()
		var all []link
		most := 1
		for rows.Next() {
			var l link
			if rows.Scan(&l.Code, &l.Target, &l.Clicks) == nil {
				most = max(most, l.Clicks)
				all = append(all, l)
			}
		}
		for i := range all {
			all[i].Wide = all[i].Clicks * 100 / most
		}
		_ = t.Execute(w, map[string]any{"Links": all, "Host": r.Host, "New": r.URL.Query().Get("new")})
	})
	http.HandleFunc("POST /{$}", func(w http.ResponseWriter, r *http.Request) {
		u, err := url.Parse(r.FormValue("target"))
		// Only web addresses. A link that runs a script would be a gift for the wrong people.
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || len(u.String()) > 2000 {
			http.Error(w, "That is not a web address.", 400)
			return
		}
		b := make([]byte, 5)
		_, _ = rand.Read(b)
		for i := range b {
			b[i] = "abcdefghjkmnpqrstuvwxyz23456789"[int(b[i])%31]
		}
		if _, err := db.Exec(`INSERT INTO links (code, target) VALUES ($1, $2)`, string(b), u.String()); err != nil {
			http.Error(w, "Please try that again.", 503)
			return
		}
		http.Redirect(w, r, "/?new="+string(b), 303)
	})
	http.HandleFunc("GET /{code}", func(w http.ResponseWriter, r *http.Request) {
		var target string
		if db.QueryRow(`UPDATE links SET clicks = clicks + 1 WHERE code = $1 RETURNING target`, r.PathValue("code")).Scan(&target) != nil {
			http.NotFound(w, r)
			return
		}
		http.Redirect(w, r, target, 302)
	})
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
