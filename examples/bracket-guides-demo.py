def dispatch(*, label, batches):
    return {"label": label, "batches": batches}


shipment = dispatch(
    label="Package [42]",
    batches=[
        {
            "name": "Primary",
            "slots": [
                {
                    "items": [(10, 20), ("Spare",)],
                    "note": "Keep [brackets] inside strings",
                },
            ],
        },
        {
            "name": "Reserve",
            "slots": [
                {
                    "items": [(30, 40), ("Reserve",)],
                    "note": "A parenthesis ) can be text.",
                },
            ],
        },
    ],
)
