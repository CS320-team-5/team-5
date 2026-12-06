from app.main import app


def test_review_routes_are_registered():
    paths = app.openapi()["paths"]
    assert "/api/reviews" in paths
    assert {"get", "post"}.issubset(paths["/api/reviews"])
    assert "/api/reviews/{review_id}" in paths
    assert {"patch", "delete"}.issubset(paths["/api/reviews/{review_id}"])
