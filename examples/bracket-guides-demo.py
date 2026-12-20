def count_ready(orders):
    ready = 0
    for order in orders:
        if order["ready"]:
            ready += 1
    return ready


orders = [
    {
        "name": "Primary",
        "ready": True,
        "slots": [
            {"items": [(10, 20), ("Spare",)]},
        ],
    },
    {
        "name": "Reserve",
        "ready": False,
        "slots": [
            {"items": [(30, 40), ("Reserve",)]},
        ],
    },
]
